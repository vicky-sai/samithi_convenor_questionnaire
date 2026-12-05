CREATE TABLE IF NOT EXISTS sdf_accounts (id VARCHAR(250) PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sdf_frameworks (id VARCHAR(250) PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sdf_forms (id VARCHAR(250) PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0, has_submitted BOOLEAN NOT NULL DEFAULT FALSE, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sdf_versions (framework_id VARCHAR(250) NOT NULL, version INTEGER NOT NULL, catalog TEXT NOT NULL, PRIMARY KEY (framework_id,version));
CREATE TABLE IF NOT EXISTS sdf_sections (
  framework_id VARCHAR(250) NOT NULL, version INTEGER NOT NULL, id VARCHAR(250) NOT NULL,
  position_index INTEGER NOT NULL, pillar_number INTEGER, kind VARCHAR(24) NOT NULL,
  is_active BOOLEAN NOT NULL, is_applicable BOOLEAN NOT NULL, labels JSONB NOT NULL, details JSONB NOT NULL,
  PRIMARY KEY (framework_id,version,id)
);
CREATE TABLE IF NOT EXISTS sdf_questions (
  framework_id VARCHAR(250) NOT NULL, version INTEGER NOT NULL, id VARCHAR(250) NOT NULL,
  section_id VARCHAR(250) NOT NULL, position_index INTEGER NOT NULL, response_type VARCHAR(24) NOT NULL,
  is_active BOOLEAN NOT NULL, is_applicable BOOLEAN NOT NULL, labels JSONB NOT NULL, details JSONB NOT NULL,
  PRIMARY KEY (framework_id,version,id),
  FOREIGN KEY(framework_id,version,section_id) REFERENCES sdf_sections(framework_id,version,id)
);
CREATE TABLE IF NOT EXISTS sdf_migrations (id VARCHAR(100) PRIMARY KEY);
CREATE TABLE IF NOT EXISTS sdf_indicator_classes (
  code VARCHAR(2) PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, position_index INTEGER NOT NULL
);
INSERT INTO sdf_indicator_classes (code,name,description,position_index) VALUES
 ('E','Essential','Prescribed minimum requirements or indispensable conditions.',1),
 ('C','Core','Fundamental developmental characteristics.',2),
 ('EN','Enrichment','Quality, diversity and effectiveness enhancements.',3),
 ('D','Diagnostic','Context, constraints and support needs. Normally not graded.',4)
 ON CONFLICT(code) DO NOTHING;
CREATE TABLE IF NOT EXISTS sdf_indicators (
  framework_id VARCHAR(250) NOT NULL, version INTEGER NOT NULL, id VARCHAR(250) NOT NULL,
  section_id VARCHAR(250) NOT NULL, position_index INTEGER NOT NULL,
  labels JSONB NOT NULL, description JSONB NOT NULL, classification VARCHAR(2) NOT NULL REFERENCES sdf_indicator_classes(code),
  critical BOOLEAN NOT NULL, is_active BOOLEAN NOT NULL, applicability TEXT NOT NULL,
  data_points JSONB NOT NULL, formula TEXT NOT NULL, outcome_rules TEXT NOT NULL,
  evaluation_enabled BOOLEAN NOT NULL, inclusion_enabled BOOLEAN NOT NULL,
  findings TEXT NOT NULL, responsibility TEXT NOT NULL, details JSONB NOT NULL,
  PRIMARY KEY (framework_id,version,id),
  FOREIGN KEY(framework_id,version,section_id) REFERENCES sdf_sections(framework_id,version,id)
);
CREATE TABLE IF NOT EXISTS sdf_indicator_questions (
  framework_id VARCHAR(250) NOT NULL, version INTEGER NOT NULL, indicator_id VARCHAR(250) NOT NULL,
  question_id VARCHAR(250) NOT NULL, position_index INTEGER NOT NULL,
  is_active BOOLEAN NOT NULL, source_selection TEXT NOT NULL CHECK(source_selection IN ('original','manual','confirmed','derived')),
  field_id VARCHAR(250), PRIMARY KEY(framework_id,version,indicator_id,question_id),
  FOREIGN KEY(framework_id,version,indicator_id) REFERENCES sdf_indicators(framework_id,version,id) ON DELETE CASCADE,
  FOREIGN KEY(framework_id,version,question_id) REFERENCES sdf_questions(framework_id,version,id)
);
CREATE TABLE IF NOT EXISTS sdf_cycles (
  id varchar(64) PRIMARY KEY, name varchar(160) NOT NULL,
  date_from date NOT NULL, date_to date NOT NULL CHECK (date_to >= date_from),
  opens_on date, closes_on date, CHECK (closes_on >= opens_on),
  status text NOT NULL CHECK(status IN ('draft','open','closed')),
  revision integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
CREATE TABLE IF NOT EXISTS sdf_cycle_frameworks (
  cycle_id varchar(64) NOT NULL REFERENCES sdf_cycles(id), framework_id varchar(250) NOT NULL,
  version integer NOT NULL, PRIMARY KEY(cycle_id,framework_id),
  FOREIGN KEY(framework_id,version) REFERENCES sdf_versions(framework_id,version)
);
CREATE TABLE IF NOT EXISTS sdf_cycle_audit (
  id bigserial PRIMARY KEY, cycle_id varchar(64) NOT NULL REFERENCES sdf_cycles(id),
  actor text NOT NULL, action text NOT NULL, detail text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sdf_question_languages (
  locale varchar(12) PRIMARY KEY,
  entries jsonb NOT NULL
);
