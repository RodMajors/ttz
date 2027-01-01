#!/usr/bin/python3 -I
import os
import secrets
import select
import subprocess
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import quote


CONFIG = Path("/etc/ttz")
PENDING = CONFIG / "pending"
MYSQL = "/usr/bin/mysql"
ACCESS = {
    "ttz_app": "SELECT, INSERT, UPDATE, DELETE",
    "ttz_migrate": "SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES, CREATE TEMPORARY TABLES",
    "ttz_backup": "SELECT, SHOW VIEW, TRIGGER",
}
PREFLIGHT = """
SELECT
  (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'ttz') +
  (SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema = 'ttz') +
  (SELECT COUNT(*) FROM information_schema.events WHERE event_schema = 'ttz'),
  (SELECT COUNT(*) FROM mysql.user WHERE User IN ('ttz_app', 'ttz_migrate', 'ttz_backup')),
  (SELECT COUNT(*) FROM mysql.db WHERE Db = 'ttz');
"""


def check_config():
    if CONFIG.is_symlink() or CONFIG.stat().st_uid != 0 or CONFIG.stat().st_mode & 0o077:
        sys.exit("停止：/etc/ttz 必须由 root 管理，且不允许其他用户访问。")
    for name in ("pending", "api.env", "worker.env", "migrate.env", "backup.cnf"):
        if os.path.lexists(CONFIG / name):
            sys.exit(f"停止：{CONFIG / name} 已存在，不会覆盖。")
    size = subprocess.check_output(
        ["/usr/bin/redis-cli", "-h", "127.0.0.1", "-n", "15", "DBSIZE"], text=True, timeout=5
    )
    if size.strip() != "0":
        sys.exit("停止：Redis 15 号库不可用或非空。")


def client_config(user, password):
    return f"[client]\nhost=127.0.0.1\nprotocol=TCP\nuser={user}\npassword={password}\n"


def stage_config(passwords):
    def database_url(user):
        password = quote(passwords[user], safe="")
        return f"DATABASE_URL=mysql://{user}:{password}@127.0.0.1:3306/ttz\n"

    shared = (
        database_url("ttz_app")
        + "REDIS_URL=redis://127.0.0.1:6379/15\n"
        + "WCL_CLIENT_ID=\nWCL_CLIENT_SECRET=\nWCL_REGION=cn\n"
        + "COS_SECRET_ID=\nCOS_SECRET_KEY=\nCOS_BUCKET=\nCOS_REGION=\n"
    )
    files = {
        "api.env": shared + "WECHAT_APP_ID=\nWECHAT_APP_SECRET=\nASSET_BASE_URL=\nCOS_PUBLIC_BASE_URL=\n",
        "worker.env": shared,
        "migrate.env": database_url("ttz_migrate"),
        "backup.cnf": client_config("ttz_backup", passwords["ttz_backup"]),
    }
    PENDING.mkdir(mode=0o700)
    for name, content in files.items():
        with (PENDING / name).open("x", encoding="utf-8") as output:
            output.write(content)
            output.flush()
            os.fsync(output.fileno())


def initialize(passwords):
    command = [
        MYSQL, "--no-defaults", "--protocol=SOCKET", "--user=root", "--password",
        "--batch", "--silent", "--skip-column-names", "--unbuffered", "--skip-reconnect",
    ]
    print("请输入 MySQL root 密码（输入时不显示）：", flush=True)
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as mysql:
        mysql.stdin.write(PREFLIGHT)
        mysql.stdin.flush()
        if not select.select([mysql.stdout], [], [], 120)[0]:
            mysql.kill()
            sys.exit("预检查超时，未执行数据库初始化。")
        result = mysql.stdout.readline().strip()
        if not result:
            sys.exit("MySQL 登录或预检查失败，未创建配置。")
        if result != "0\t0\t0":
            sys.exit("停止：ttz 库非空、已有同名账号或已有授权。未修改数据库。")
        stage_config(passwords)
        statements = ["CREATE DATABASE IF NOT EXISTS ttz CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"]
        accounts = [f"'{user}'@'127.0.0.1' IDENTIFIED BY '{password}'" for user, password in passwords.items()]
        statements.append("CREATE USER " + ", ".join(accounts) + ";")
        for user, privileges in ACCESS.items():
            statements.append(f"GRANT {privileges} ON ttz.* TO '{user}'@'127.0.0.1';")
        mysql.communicate("\n".join(statements) + "\n")
        if mysql.returncode:
            sys.exit("初始化未完成。请保留 /etc/ttz/pending，勿重试或发送密码。")


def verify(passwords):
    for user, password in passwords.items():
        with NamedTemporaryFile(mode="w", dir=PENDING) as options:
            options.write(client_config(user, password))
            options.flush()
            result = subprocess.check_output(
                [MYSQL, f"--defaults-file={options.name}", "--batch", "--skip-column-names",
                 "--database=ttz", "--execute=SELECT CURRENT_USER(), DATABASE()"],
                text=True, timeout=10,
            )
        if result.strip() != f"{user}@127.0.0.1\tttz":
            sys.exit(f"{user} 身份验证失败，请保留 /etc/ttz/pending。")
        print(f"{user} 连接验证通过")


def main():
    if os.geteuid() != 0 or not sys.stdin.isatty():
        sys.exit("请在 SSH 终端执行 sudo /usr/local/sbin/ttz-init-db")
    os.umask(0o077)
    check_config()
    passwords = {user: "Aa7!" + secrets.token_hex(24) for user in ACCESS}
    initialize(passwords)
    verify(passwords)
    print("TTZ 初始化成功。配置暂存于 /etc/ttz/pending，尚未启用，也未执行 Prisma 迁移。")


if __name__ == "__main__":
    main()
