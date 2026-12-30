ALTER TABLE `tool_links`
  MODIFY COLUMN `is_active` TINYINT NOT NULL DEFAULT 1 COMMENT '是否公开展示：0停用 1启用';
