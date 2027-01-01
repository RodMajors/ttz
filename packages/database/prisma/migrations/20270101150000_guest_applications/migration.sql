ALTER TABLE `users`
  DROP CHECK `chk_users_approval`,
  MODIFY COLUMN `is_approved` TINYINT NOT NULL DEFAULT 3 COMMENT '成员状态：0待审核，1已通过，2已拒绝，3访客',
  ADD COLUMN `applied_at` DATETIME(0) NULL COMMENT '最近一次主动提交入会申请的时间',
  ADD CONSTRAINT `chk_users_membership` CHECK (`is_approved` IN (0, 1, 2, 3));

UPDATE `users` SET `applied_at` = `created_at` WHERE `is_approved` = 0;
