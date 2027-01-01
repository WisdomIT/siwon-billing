-- 0005: 기준 가격의 구성 (BILLING_LOGIC §4 "기준 가격", HISTORY D70)
-- 가정 가격은 국 개수·반찬 개수·주 횟수로 정해진다. 구성은 분류라서 버전으로 쌓지 않는다.
-- 구성이 없는 기준 가격(회사 기본, 직접 이름 붙인 가격)은 모두 NULL.

ALTER TABLE price_plans ADD COLUMN kind TEXT CHECK (kind IS NULL OR kind IN ('household','company'));
ALTER TABLE price_plans ADD COLUMN soup_count INTEGER CHECK (soup_count IS NULL OR soup_count >= 0);
ALTER TABLE price_plans ADD COLUMN side_count INTEGER CHECK (side_count IS NULL OR side_count >= 0);
ALTER TABLE price_plans ADD COLUMN per_week INTEGER CHECK (per_week IS NULL OR per_week >= 0);

-- 예전 기준 가격은 지우고 새 가격표로 시작한다 (#22 결정 1, 아직 개발 중).
-- 그 기준 가격을 고른 고객의 단가 설정도 함께 지운다 → 다시 골라야 한다.
-- 지운 행을 가리키는 예전 작업은 되돌릴 수 없으므로, 여기까지의 기록은 실행 취소 대상에서 뺀다(undo_floor_seq).
INSERT OR REPLACE INTO meta (key, value)
  SELECT 'undo_floor_seq', (SELECT CAST(COALESCE(MAX(seq), 0) AS TEXT) FROM command_log)
  WHERE EXISTS (SELECT 1 FROM price_plans);
DELETE FROM customer_price_versions WHERE mode = 'plan';
DELETE FROM price_plan_versions;
DELETE FROM price_plans;

-- 가격표 (packages/commands/src/defaultPlans.ts 와 같아야 한다. 테스트로 대조)
INSERT INTO price_plans (name, sort_order, archived_at, created_at, kind, soup_count, side_count, per_week) VALUES
  ('국2 반찬4 · 주1회',  1, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 2, 4, 1),
  ('국2 반찬5 · 주1회',  2, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 2, 5, 1),
  ('국1 반찬4 · 주2회',  3, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 1, 4, 2),
  ('국1 반찬5 · 주2회',  4, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 1, 5, 2),
  ('국1 반찬4 · 주3회',  5, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 1, 4, 3),
  ('국1 반찬5 · 주3회',  6, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 1, 5, 3),
  ('국1 반찬4 · 주4회',  7, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 1, 4, 4),
  ('국1 반찬5 · 주4회',  8, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 1, 5, 4),
  ('국1 반찬4 · 주5회',  9, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 1, 4, 5),
  ('국1 반찬5 · 주5회', 10, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'household', 1, 5, 5),
  ('회사 기본',         11, NULL, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 'company', NULL, NULL, NULL);

INSERT INTO price_plan_versions (plan_id, effective_from, unit_price, created_seq, created_at)
  SELECT p.id, '2000-01-01', v.column2, 0, p.created_at
  FROM price_plans p
  JOIN (VALUES
    ('국2 반찬4 · 주1회', 23000),
    ('국2 반찬5 · 주1회', 27000),
    ('국1 반찬4 · 주2회', 19000),
    ('국1 반찬5 · 주2회', 23000),
    ('국1 반찬4 · 주3회', 18000),
    ('국1 반찬5 · 주3회', 22000),
    ('국1 반찬4 · 주4회', 18000),
    ('국1 반찬5 · 주4회', 22000),
    ('국1 반찬4 · 주5회', 17500),
    ('국1 반찬5 · 주5회', 21500),
    ('회사 기본', 6500)
  ) v ON v.column1 = p.name
  ;
