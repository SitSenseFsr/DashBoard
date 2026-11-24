-- SitSense SQLite schema, version 2. 상세설계서 5.1(ERD)의 9개 테이블을 따른다.
-- 시간은 모두 UTC ISO 8601 문자열(예: 2026-11-08T03:12:45.000Z)로 저장한다.
-- 설계서와 다른 점은 README "DB" 절에 적는다.

CREATE TABLE IF NOT EXISTS user (
    user_id       INTEGER PRIMARY KEY,
    user_name     TEXT    NOT NULL,
    threshold_sec INTEGER NOT NULL DEFAULT 30,
    alert_method  TEXT    NOT NULL DEFAULT 'dashboard',  -- 'vibration' | 'dashboard'
    created_at    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS baseline (
    baseline_id       INTEGER PRIMARY KEY,
    user_id           INTEGER NOT NULL REFERENCES user (user_id),
    sensor_mean       TEXT    NOT NULL,  -- JSON: {"S01": 0.41, ...}
    sensor_std        TEXT    NOT NULL,  -- JSON
    lr_ratio_mean     REAL,
    lr_ratio_std      REAL,
    fb_ratio_mean     REAL,
    fb_ratio_std      REAL,
    cop_x_mean        REAL,
    cop_y_mean        REAL,
    back_contact_mean REAL,
    is_active         INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS sensor_layout (
    sensor_id TEXT PRIMARY KEY,  -- S01~S16, B01~B06
    part      TEXT NOT NULL,     -- 'seat' | 'back'
    side      TEXT NOT NULL,     -- 'left' | 'right' | 'center'(홀수 격자의 가운데 열)
    region    TEXT NOT NULL,     -- 'front' | 'back' (등받이는 'upper' | 'lower'), 가운데 줄은 'center'
    pos_x     REAL NOT NULL,     -- -1(왼쪽) ~ 1(오른쪽)
    pos_y     REAL NOT NULL,     -- -1(앞/위) ~ 1(뒤/아래)
    channel   INTEGER            -- frame.raw 인덱스, 연결 전이면 NULL
);

CREATE TABLE IF NOT EXISTS session (
    session_id  INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES user (user_id),
    baseline_id INTEGER REFERENCES baseline (baseline_id),  -- Baseline 생성 전에는 NULL
    mode        TEXT    NOT NULL DEFAULT 'normal',          -- 'normal' | 'calibration'
    start_at    TEXT    NOT NULL,
    end_at      TEXT                                         -- 진행 중이면 NULL
);

CREATE TABLE IF NOT EXISTS sensor_frame (
    frame_id    INTEGER PRIMARY KEY,
    session_id  INTEGER NOT NULL REFERENCES session (session_id),
    seq         INTEGER NOT NULL,  -- 서버가 매기는 1초 순번. 빠진 번호가 있으면 저장 누락
    frame_count INTEGER NOT NULL,  -- 이 1초에 집계한 20Hz 프레임 수. 적으면 수신 누락
    measured_at TEXT    NOT NULL   -- 1초 구간의 끝 시각
);
CREATE INDEX IF NOT EXISTS idx_sensor_frame_session ON sensor_frame (session_id, measured_at);

CREATE TABLE IF NOT EXISTS sensor_value (
    frame_id  INTEGER NOT NULL REFERENCES sensor_frame (frame_id),
    sensor_id TEXT    NOT NULL REFERENCES sensor_layout (sensor_id),
    raw_value INTEGER NOT NULL,  -- 1초 중앙값(ADC 0~4095)
    PRIMARY KEY (frame_id, sensor_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS posture_record (
    record_id       INTEGER PRIMARY KEY,
    frame_id        INTEGER NOT NULL UNIQUE REFERENCES sensor_frame (frame_id),
    is_seated       INTEGER NOT NULL,
    lr_ratio        REAL,  -- 좌우 균형 f1, -1~1, 양수면 왼쪽이 무겁다
    fb_ratio        REAL,  -- 앞뒤 균형 f2, -1~1, 양수면 앞쪽이 무겁다
    seat_back_ratio REAL,  -- 등받이 연결 전이라 NULL
    cop_x           REAL,  -- 미착석이면 NULL
    cop_y           REAL,
    posture         TEXT,  -- 자세 분류 전이라 NULL
    confidence      REAL
);

CREATE TABLE IF NOT EXISTS posture_episode (
    episode_id   INTEGER PRIMARY KEY,
    session_id   INTEGER NOT NULL REFERENCES session (session_id),
    posture      TEXT    NOT NULL,
    start_at     TEXT    NOT NULL,
    end_at       TEXT,
    duration_sec INTEGER,
    change_type  TEXT  -- 'transient' | 'sustained'
);

CREATE TABLE IF NOT EXISTS alert_event (
    alert_id    INTEGER PRIMARY KEY,
    episode_id  INTEGER NOT NULL REFERENCES posture_episode (episode_id),
    alerted_at  TEXT    NOT NULL,
    method      TEXT    NOT NULL,
    status      TEXT    NOT NULL,  -- 'raised' | 'resolved'
    resolved_at TEXT
);

-- version 2: 서버 설정값(지금 앉은 사용자 등). 설계서에 없는 테이블이다
CREATE TABLE IF NOT EXISTS app_setting (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_baseline_user ON baseline (user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_alert_event_time ON alert_event (alerted_at);
