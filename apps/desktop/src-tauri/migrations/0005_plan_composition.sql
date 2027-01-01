-- 0005: 기준 가격의 구성 (BILLING_LOGIC §4 "기준 가격", HISTORY D70)
-- 가정 가격은 국 개수·반찬 개수·주 횟수로 정해진다. 구성은 분류라서 버전으로 쌓지 않는다.
-- 구성이 없는 기준 가격(회사 기본, 직접 이름 붙인 가격)은 모두 NULL.

ALTER TABLE price_plans ADD COLUMN kind TEXT CHECK (kind IS NULL OR kind IN ('household','company'));
ALTER TABLE price_plans ADD COLUMN soup_count INTEGER CHECK (soup_count IS NULL OR soup_count >= 0);
ALTER TABLE price_plans ADD COLUMN side_count INTEGER CHECK (side_count IS NULL OR side_count >= 0);
ALTER TABLE price_plans ADD COLUMN per_week INTEGER CHECK (per_week IS NULL OR per_week >= 0);

-- 예전 기준 가격은 '쓰지 않음'으로 돌린다. 이미 고른 고객과 지난 기록은 그대로 둔다.
UPDATE price_plans SET archived_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE archived_at IS NULL;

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
  WHERE p.archived_at IS NULL;
