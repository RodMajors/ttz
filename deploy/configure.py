#!/usr/bin/python3 -I
import fcntl
import getpass
import os
import re
import sys
import warnings
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit


PENDING = Path("/etc/ttz/pending")
API_ONLY = {
    "WECHAT_APP_ID": "微信小程序 AppID",
    "WECHAT_APP_SECRET": "微信小程序 AppSecret",
    "ASSET_BASE_URL": "游戏素材 HTTPS 根地址",
    "COS_PUBLIC_BASE_URL": "COS 公开 HTTPS 根地址（与素材地址相同可留空）",
}
SHARED = {
    "WCL_CLIENT_ID": "Warcraft Logs Client ID",
    "WCL_CLIENT_SECRET": "Warcraft Logs Client Secret",
    "COS_BUCKET": "COS 存储桶完整名称（含末尾数字）",
    "COS_REGION": "COS 地域代码（例如 ap-guangzhou）",
    "COS_SECRET_ID": "COS SecretId",
    "COS_SECRET_KEY": "COS SecretKey",
}
HIDDEN = {"WECHAT_APP_SECRET", "WCL_CLIENT_SECRET", "COS_SECRET_ID", "COS_SECRET_KEY"}


def read_env(path, fields):
    info = path.lstat()
    if not path.is_file() or path.is_symlink() or info.st_uid or info.st_mode & 0o077 or info.st_nlink != 1:
        sys.exit(f"{path.name} 不是安全的 root 专用配置文件，已停止。")
    values = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        name, sep, value = line.partition("=")
        if not sep or name in values or not re.fullmatch(r"[A-Z][A-Z0-9_]*", name):
            sys.exit(f"{path.name} 格式错误或有重复字段，已停止。")
        values[name] = value
    if not set(fields).issubset(values) or not values.get("DATABASE_URL") or not values.get("REDIS_URL"):
        sys.exit(f"{path.name} 缺少初始化字段，已停止。")
    return values


def write_env(path, values):
    with NamedTemporaryFile(mode="w", dir=path.parent, encoding="utf-8", delete=False) as temp:
        try:
            for name, value in values.items():
                temp.write(f"{name}={value}\n")
            temp.flush()
            os.fsync(temp.fileno())
            os.replace(temp.name, path)
        finally:
            Path(temp.name).unlink(missing_ok=True)


def valid(name, value):
    if not value.isprintable() or any(char.isspace() for char in value) or value[0] in "\"'":
        return False
    if name == "WECHAT_APP_ID":
        return bool(re.fullmatch(r"wx[0-9a-fA-F]{16}", value))
    if name.endswith("_BASE_URL"):
        try:
            url = urlsplit(value)
            return bool(url.scheme == "https" and url.hostname and not (url.username or url.password or url.query or url.fragment))
        except ValueError:
            return False
    return not value.startswith(name + "=")


def prompt(name, label, current):
    while True:
        hint = "回车保留" if current else "回车跳过"
        if name == "COS_PUBLIC_BASE_URL" and current:
            hint += "，输入 - 清空"
        message = f"{label} [{hint}]："
        value = (getpass.getpass(message) if name in HIDDEN else input(message)).strip()
        if not value:
            return current
        if name == "COS_PUBLIC_BASE_URL" and value == "-":
            return ""
        if valid(name, value):
            return value.rstrip("/") if name.endswith("_BASE_URL") else value
        print("格式不正确。只输入值，不带引号、空格或变量名。")


def configure():
    api_path, worker_path = PENDING / "api.env", PENDING / "worker.env"
    fields = API_ONLY | SHARED
    api = read_env(api_path, fields)
    worker = read_env(worker_path, SHARED)
    if any(api[key] != worker[key] for key in ("DATABASE_URL", "REDIS_URL")):
        sys.exit("API 和 Worker 数据库或 Redis 设置不同，已停止。")
    print("仅修改暂存配置。密钥不回显；Ctrl+C 取消。共用字段以 API 为准，同步到 Worker。")
    if any(api[key] != worker[key] for key in SHARED):
        print("注意：原有共用字段不一致，保存时会以本次 API 设置覆盖 Worker 对应字段。")
    updated = {key: prompt(key, label, api[key]) for key, label in fields.items()}
    missing = [key for key in fields if not updated[key] and key != "COS_PUBLIC_BASE_URL"]
    print("未填写：" + "、".join(missing) if missing else "字段已填齐，尚未验证第三方凭证。")
    if input("保存到 /etc/ttz/pending？输入 yes 确认：").strip() != "yes":
        sys.exit("已取消，未保存。")
    write_env(api_path, api | updated)
    write_env(worker_path, worker | {key: updated[key] for key in SHARED})
    print("配置已暂存，未启用，未启动服务。")


def main():
    if os.geteuid() != 0 or not sys.stdin.isatty():
        sys.exit("请在 SSH 终端执行 sudo /usr/local/sbin/ttz-configure")
    os.umask(0o077)
    warnings.simplefilter("error", getpass.GetPassWarning)
    for directory in (PENDING.parent, PENDING):
        info = directory.lstat()
        if directory.is_symlink() or info.st_uid or info.st_mode & 0o077:
            sys.exit("配置目录权限异常，已停止。")
    lock = os.open(PENDING, os.O_DIRECTORY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        configure()
    finally:
        os.close(lock)


if __name__ == "__main__":
    try:
        main()
    except (EOFError, KeyboardInterrupt, getpass.GetPassWarning):
        sys.exit("操作中断。可重新运行检查暂存配置。")
    except (OSError, UnicodeError):
        sys.exit("暂存配置读写失败，请检查文件、权限及是否有其他配置进程。")
