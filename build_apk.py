# -*- coding: utf-8 -*-
"""影匣 · 安卓 APK 构建脚本（不依赖 Gradle）

用法：
    python build_apk.py
可选环境变量：
    ANDROID_SDK_ROOT  安卓 SDK 路径
    JAVA_HOME         JDK 17 路径

工具链只需装一次：
    sdkmanager "platforms;android-34" "build-tools;34.0.0"
"""
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

ROOT = Path(__file__).resolve().parent
ANDROID = ROOT / "android"
BUILD = ANDROID / "build"
DIST = ROOT / "dist"
KS = ANDROID / "keystore" / "yingxia.jks"
KS_PASS = "yingxia123"
KS_ALIAS = "yingxia"
APP_VERSION = "3.9.1"
APP_FILE = f"yingxia-{APP_VERSION}.apk"

DEFAULT_SDK = Path(os.environ.get("LOCALAPPDATA", "")) / "yingxia-build" / "sdk"
DEFAULT_JDK = Path(os.environ.get("LOCALAPPDATA", "")) / "yingxia-build" / "jdk"


def fail(message):
    print("\n[构建失败] " + message)
    sys.exit(1)


def find_jdk():
    candidates = []
    if os.environ.get("JAVA_HOME"):
        candidates.append(Path(os.environ["JAVA_HOME"]))
    candidates.append(DEFAULT_JDK)
    for base in candidates:
        if (base / "bin" / "javac.exe").exists():
            return base
        if base.exists():
            for javac in base.glob("*/bin/javac.exe"):
                return javac.parent.parent
    fail("找不到 JDK，请先安装 JDK 17，或设置 JAVA_HOME。")


def find_tool(folder: Path, name: str):
    for candidate in [folder / name, folder / (name + ".exe"), folder / (name + ".bat")]:
        if candidate.exists():
            return candidate
    fail(f"找不到构建工具 {name}，请确认 SDK build-tools 已安装。")


def run(cmd, env=None):
    display = " ".join(str(x) for x in cmd)
    print("  >", display)
    result = subprocess.run(cmd, env=env)
    if result.returncode != 0:
        fail(f"命令执行失败（{result.returncode}）：{display}")


def run_bat(bat: Path, args):
    # Windows 上 .bat 需要通过 cmd 启动
    run(["cmd", "/c", str(bat), *[str(a) for a in args]])


def copy_web_assets():
    target = BUILD / "assets" / "www"
    shutil.rmtree(target, ignore_errors=True)
    target.mkdir(parents=True, exist_ok=True)
    for name in ["index.html", "styles.css", "manifest.webmanifest"]:
        shutil.copy2(ROOT / name, target / name)
    shutil.copytree(ROOT / "js", target / "js")
    shutil.copytree(ROOT / "icons", target / "icons")
    print("  网页资源已复制到", target)


def main():
    jdk = find_jdk()
    os.environ.setdefault("JAVA_HOME", str(jdk))  # d8.bat / apksigner.bat 依赖 JAVA_HOME
    sdk = Path(os.environ.get("ANDROID_SDK_ROOT") or DEFAULT_SDK)
    platform = sdk / "platforms" / "android-34" / "android.jar"
    if not platform.exists():
        fail(f"缺少 {platform}，请先安装 platforms;android-34。")

    build_tools = sorted((sdk / "build-tools").glob("*")) if (sdk / "build-tools").exists() else []
    if not build_tools:
        fail("缺少 build-tools，请先安装 build-tools;34.0.0。")
    bt = build_tools[-1]
    aapt2 = find_tool(bt, "aapt2")
    d8 = find_tool(bt, "d8")
    zipalign = find_tool(bt, "zipalign")
    apksigner = find_tool(bt, "apksigner")
    javac = jdk / "bin" / "javac.exe"
    keytool = jdk / "bin" / "keytool.exe"
    print(f"JDK   : {jdk}")
    print(f"SDK   : {sdk}")
    print(f"BUILD : {bt}")

    if BUILD.exists():
        shutil.rmtree(BUILD)
    BUILD.mkdir(parents=True)
    DIST.mkdir(exist_ok=True)
    copy_web_assets()

    print("\n1/6 编译资源")
    res_zip = BUILD / "res.zip"
    run([str(aapt2), "compile", "--dir", str(ANDROID / "res"), "-o", str(res_zip)])

    print("\n2/6 链接清单与资源")
    unsigned = BUILD / "app-unsigned.apk"
    gen = BUILD / "gen"
    gen.mkdir()
    run([
        str(aapt2), "link",
        "-o", str(unsigned),
        "-I", str(platform),
        "--manifest", str(ANDROID / "AndroidManifest.xml"),
        "-R", str(res_zip),
        "--java", str(gen),
        "--min-sdk-version", "29",
        "--target-sdk-version", "34",
        "-A", str(BUILD / "assets"),
        "--auto-add-overlay",
    ])

    print("\n3/6 编译 Java")
    classes = BUILD / "classes"
    classes.mkdir()
    run([
        str(javac), "--release", "11", "-encoding", "UTF-8",
        "-classpath", str(platform),
        "-d", str(classes),
        str(gen / "com" / "yingxia" / "app" / "R.java"),
        str(ANDROID / "java" / "com" / "yingxia" / "app" / "MainActivity.java"),
    ])

    print("\n4/6 生成 classes.dex")
    dex_dir = BUILD / "dex"
    dex_dir.mkdir()
    class_files = [str(p) for p in classes.rglob("*.class")]
    run_bat(d8, ["--min-api", "29", "--lib", str(platform), "--output", str(dex_dir), *class_files])
    dex = dex_dir / "classes.dex"
    if not dex.exists():
        fail("d8 没有生成 classes.dex")
    with zipfile.ZipFile(unsigned, "a", zipfile.ZIP_DEFLATED) as z:
        z.write(dex, "classes.dex")

    print("\n5/6 对齐")
    aligned = BUILD / "app-aligned.apk"
    run([str(zipalign), "-f", "4", str(unsigned), str(aligned)])

    print("\n6/6 签名")
    KS.parent.mkdir(parents=True, exist_ok=True)
    if not KS.exists():
        run([
            str(keytool), "-genkeypair", "-keystore", str(KS),
            "-alias", KS_ALIAS, "-keyalg", "RSA", "-keysize", "2048",
            "-validity", "10000",
            "-storepass", KS_PASS, "-keypass", KS_PASS,
            "-dname", "CN=Yingxia, OU=Personal, O=Local, L=Local, ST=Local, C=CN",
        ])
    out = DIST / APP_FILE
    if out.exists():
        out.unlink()
    run_bat(apksigner, [
        "sign", "--ks", str(KS), "--ks-key-alias", KS_ALIAS,
        "--ks-pass", f"pass:{KS_PASS}", "--key-pass", f"pass:{KS_PASS}",
        "--v4-signing-enabled", "false",
        "--out", str(out), str(aligned),
    ])
    run_bat(apksigner, ["verify", "--print-certs", str(out)])

    size = out.stat().st_size / (1024 * 1024)
    print(f"\n完成：{out}  ({size:.2f} MB)")
    print("把 APK 发到手机安装即可。更新版本时请保留 android/keystore/yingxia.jks。")


if __name__ == "__main__":
    main()
