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
