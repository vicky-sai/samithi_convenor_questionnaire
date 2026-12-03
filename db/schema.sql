CREATE TABLE IF NOT EXISTS convenors (
  phone TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  state TEXT NOT NULL,
  district TEXT NOT NULL,
  samithi TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('convenor','dp'))
);

CREATE TABLE IF NOT EXISTS assessments (
  phone TEXT PRIMARY KEY REFERENCES convenors(phone),
  catalog_version TEXT NOT NULL DEFAULT 'demo-v1',
  answers JSONB NOT NULL DEFAULT '{}',
  confirmations JSONB NOT NULL DEFAULT '{}',
  has_submitted BOOLEAN NOT NULL DEFAULT FALSE,
  grade JSONB,
  submitted_at TEXT,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS prior_assessments (
  phone TEXT NOT NULL REFERENCES convenors(phone),
  rubric_version TEXT NOT NULL,
  assessed_on TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  PRIMARY KEY (phone, rubric_version, assessed_on)
);
