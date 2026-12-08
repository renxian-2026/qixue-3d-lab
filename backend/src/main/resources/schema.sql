-- 启学三维 · MySQL 5.7 建表与种子数据（每次启动执行，幂等）
CREATE TABLE IF NOT EXISTS users (
  uid         BIGINT AUTO_INCREMENT PRIMARY KEY,
  role        VARCHAR(10)  NOT NULL COMMENT 'student / teacher',
  account     VARCHAR(32)  NOT NULL COMMENT '学生学号 / 教师手机号',
  name        VARCHAR(64)  NOT NULL,
  salt        VARCHAR(32)  NOT NULL,
  pwd_hash    CHAR(64)     NOT NULL,
  must_change TINYINT(1)   NOT NULL DEFAULT 1 COMMENT '首次登录强制改密',
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_account (account)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='用户表';

CREATE TABLE IF NOT EXISTS classes (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  teacher_uid BIGINT      NOT NULL,
  name        VARCHAR(64) NOT NULL,
  code        CHAR(6)     NOT NULL COMMENT '6 位加入邀请码',
  created_at  TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='班级表';

CREATE TABLE IF NOT EXISTS class_members (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  class_id    BIGINT    NOT NULL,
  student_uid BIGINT    NOT NULL,
  joined_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_member (class_id, student_uid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='班级成员表';

CREATE TABLE IF NOT EXISTS sessions (
  token      CHAR(36)  NOT NULL PRIMARY KEY,
  uid        BIGINT    NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='登录会话（7 天有效）';

CREATE TABLE IF NOT EXISTS records (
  id       BIGINT AUTO_INCREMENT PRIMARY KEY,
  uid      BIGINT       NOT NULL,
  slug     VARCHAR(64)  NOT NULL,
  title    VARCHAR(128) NOT NULL,
  visits   INT          NOT NULL DEFAULT 0,
  seconds  INT          NOT NULL DEFAULT 0,
  first_at BIGINT       NOT NULL DEFAULT 0,
  last_at  BIGINT       NOT NULL DEFAULT 0,
  UNIQUE KEY uk_user_course (uid, slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课件学习记录';

-- 种子账号：初始密码均为 Qixue@2026（盐 demo-salt-change-me 的 SHA-256），首次登录强制修改
INSERT INTO users (role, account, name, salt, pwd_hash, must_change)
VALUES ('student', '202400000001', '演示学生', 'demo-salt-change-me', 'd853a44749b9f8b6d3f389bfa97aa4bff2fa2f21399d4e7d4f2d33779683c074', 1)
ON DUPLICATE KEY UPDATE account = account;
INSERT INTO users (role, account, name, salt, pwd_hash, must_change)
VALUES ('teacher', '13900000000', '演示教师', 'demo-salt-change-me', 'd853a44749b9f8b6d3f389bfa97aa4bff2fa2f21399d4e7d4f2d33779683c074', 1)
ON DUPLICATE KEY UPDATE account = account;
