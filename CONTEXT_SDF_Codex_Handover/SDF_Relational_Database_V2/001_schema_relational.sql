-- SDF V2 fully relational schema | MySQL 8.4 | fresh database only
-- Replaces original 001_initial.sql. Do not run on a populated database.
SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- Stable reference for each translatable label, question, instruction or explanation.
CREATE TABLE translation_key (id BIGINT PRIMARY KEY AUTO_INCREMENT, code VARCHAR(200) NOT NULL UNIQUE, context TEXT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Supported locales and fallback policy; inactive locales remain available to translators.
CREATE TABLE language_locale (code VARCHAR(35) PRIMARY KEY, native_name VARCHAR(120) NOT NULL, direction ENUM('LTR','RTL') NOT NULL DEFAULT 'LTR', fallback_code VARCHAR(35), active BOOLEAN NOT NULL DEFAULT TRUE, FOREIGN KEY(fallback_code) REFERENCES language_locale(code)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Immutable translation release after publication.
CREATE TABLE translation_release (id BIGINT PRIMARY KEY AUTO_INCREMENT, status ENUM('DRAFT','APPROVED','PUBLISHED','ARCHIVED') NOT NULL, created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), published_at DATETIME(6)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- One language-specific text per release and key; source hash supports staleness review.
CREATE TABLE translation_entry (release_id BIGINT NOT NULL, key_id BIGINT NOT NULL, locale_code VARCHAR(35) NOT NULL, content TEXT NOT NULL, source_hash CHAR(64) NOT NULL, status ENUM('DRAFT','REVIEWED','APPROVED','STALE') NOT NULL, PRIMARY KEY(release_id,key_id,locale_code), FOREIGN KEY(release_id) REFERENCES translation_release(id), FOREIGN KEY(key_id) REFERENCES translation_key(id), FOREIGN KEY(locale_code) REFERENCES language_locale(code)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Organisational categories, independently extensible.
CREATE TABLE category (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(80) NOT NULL,
  label_key_id BIGINT NOT NULL,
  FOREIGN KEY (label_key_id) REFERENCES translation_key (id),
  active BOOLEAN NOT NULL DEFAULT 1,
  UNIQUE (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- One category-specific framework identity; selects published common configuration and translation release.
CREATE TABLE framework (id BIGINT PRIMARY KEY AUTO_INCREMENT, category_id BIGINT NOT NULL, code VARCHAR(80) NOT NULL UNIQUE, UNIQUE(id,category_id), FOREIGN KEY(category_id) REFERENCES category(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Permanent identity of each configurable component; type and code never depend on language.
CREATE TABLE master_entity (id BIGINT PRIMARY KEY AUTO_INCREMENT, entity_type ENUM('PILLAR','SECTION','QUESTION','FIELD','OPTION','INDICATOR','DATA_POINT','FORMULA','FINDING','RECOMMENDATION','ACTIVITY','GROUP') NOT NULL, code VARCHAR(120) NOT NULL, UNIQUE(entity_type,code), UNIQUE(id,entity_type)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- One immutable common configuration release; category variants belong to this release.
CREATE TABLE configuration_version (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  version_no INT NOT NULL,
  name VARCHAR(200) NOT NULL,
  status ENUM('DRAFT','APPROVED','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
  lock_version INT NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  published_at DATETIME(6),
  UNIQUE (version_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Pins a common configuration release and a translation release for one category; immutable after publication.
CREATE TABLE framework_version (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  framework_id BIGINT NOT NULL,
  category_id BIGINT NOT NULL,
  configuration_version_id BIGINT NOT NULL,
  version_no INT NOT NULL,
  translation_release_id BIGINT NOT NULL,
  status ENUM('DRAFT','APPROVED','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
  lock_version INT NOT NULL DEFAULT 0,
  published_at DATETIME(6),
  UNIQUE (framework_id,version_no),
  UNIQUE (id,category_id),
  FOREIGN KEY (framework_id,category_id) REFERENCES framework (id,category_id),
  FOREIGN KEY (configuration_version_id) REFERENCES configuration_version (id),
  FOREIGN KEY (translation_release_id) REFERENCES translation_release (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Shared versioned definition, or a variant only when a category has different settings. Parent is stable entity identity, resolved in effective category mapping.
CREATE TABLE entity_definition (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  configuration_version_id BIGINT NOT NULL,
  entity_id BIGINT NOT NULL,
  variant_code VARCHAR(80) NOT NULL DEFAULT 'BASE',
  parent_entity_id BIGINT,
  active BOOLEAN NOT NULL DEFAULT 1,
  display_order INT NOT NULL DEFAULT 0,
  label_key_id BIGINT,
  FOREIGN KEY (label_key_id) REFERENCES translation_key (id),
  help_key_id BIGINT,
  FOREIGN KEY (help_key_id) REFERENCES translation_key (id),
  description_key_id BIGINT,
  FOREIGN KEY (description_key_id) REFERENCES translation_key (id),
  UNIQUE (configuration_version_id,entity_id,variant_code),
  UNIQUE (configuration_version_id,entity_id,id),
  FOREIGN KEY (configuration_version_id) REFERENCES configuration_version (id),
  FOREIGN KEY (entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (parent_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Defines category applicability and effective variant. BOTH = two category mappings to one definition unless a variant is needed. Absence = not applicable.
CREATE TABLE entity_category_applicability (
  configuration_version_id BIGINT NOT NULL,
  entity_id BIGINT NOT NULL,
  category_id BIGINT NOT NULL,
  definition_id BIGINT NOT NULL,
  review_status ENUM('UNCONFIRMED','CONFIRMED') NOT NULL DEFAULT 'UNCONFIRMED',
  PRIMARY KEY (configuration_version_id,entity_id,category_id),
  FOREIGN KEY (configuration_version_id,entity_id,definition_id) REFERENCES entity_definition (configuration_version_id,entity_id,id),
  FOREIGN KEY (category_id) REFERENCES category (id),
  INDEX (configuration_version_id,category_id,entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Section subtype marker; label and order in entity_definition.
CREATE TABLE section_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Pillar gradation and overall inclusion; null denotes policy not yet configured.
CREATE TABLE pillar_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  graded BOOLEAN,
  include_in_overall BOOLEAN,
  policy_status ENUM('UNCONFIRMED','APPROVED') NOT NULL DEFAULT 'UNCONFIRMED',
  CHECK (include_in_overall IS NULL OR include_in_overall=0 OR graded=1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Question-specific instructions, required behaviour, source trace and conditional applicability review.
CREATE TABLE question_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  required_when_applicable BOOLEAN NOT NULL DEFAULT 1,
  source_code VARCHAR(120),
  source_table_index INT,
  applicability_note_key_id BIGINT,
  FOREIGN KEY (applicability_note_key_id) REFERENCES translation_key (id),
  applicability_status ENUM('NOT_REQUIRED','REVIEW_REQUIRED','CONFIGURED') NOT NULL DEFAULT 'NOT_REQUIRED'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Profile and questionnaire groups, including repeatable records and fixed role/wing context.
CREATE TABLE group_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  repeatable BOOLEAN NOT NULL DEFAULT 0,
  allow_add_remove BOOLEAN NOT NULL DEFAULT 0,
  wing_code VARCHAR(12),
  role_code VARCHAR(80),
  source_mode VARCHAR(40)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Typed input settings, validation bounds, read-only and source policy. NULL max selections means unlimited, not zero.
CREATE TABLE field_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  response_type ENUM('TEXT','INTEGER','DECIMAL','DATE','DATETIME','BOOLEAN','SINGLE_SELECT','MULTI_SELECT','CATALOG_SINGLE_SELECT','CATALOG_MULTI_SELECT') NOT NULL,
  required BOOLEAN NOT NULL DEFAULT 0,
  allow_unknown BOOLEAN NOT NULL DEFAULT 1,
  read_only BOOLEAN NOT NULL DEFAULT 0,
  optional BOOLEAN NOT NULL DEFAULT 0,
  min_numeric DECIMAL(28,8),
  max_numeric DECIMAL(28,8),
  min_selections INT,
  max_selections INT,
  source_mode ENUM('READ_ONLY_SOURCE','MANUAL','DERIVED','PREPOPULATE_EDITABLE','PARALLEL','BACKEND_ONLY') NOT NULL,
  identity_source VARCHAR(80),
  reference_year SMALLINT,
  population_code VARCHAR(80),
  unknown_label_key_id BIGINT,
  FOREIGN KEY (unknown_label_key_id) REFERENCES translation_key (id),
  validation_note TEXT,
  applicability_review BOOLEAN NOT NULL DEFAULT 0,
  configuration_review BOOLEAN NOT NULL DEFAULT 0,
  CHECK (min_selections IS NULL OR min_selections>=0),
  CHECK (max_selections IS NULL OR max_selections>=0),
  CHECK (min_selections IS NULL OR max_selections IS NULL OR min_selections<=max_selections),
  CHECK (min_numeric IS NULL OR max_numeric IS NULL OR min_numeric<=max_numeric)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Option attributes; parent_entity_id on entity_definition is the field entity.
CREATE TABLE option_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  exclusive BOOLEAN NOT NULL DEFAULT 0,
  requires_other_text BOOLEAN NOT NULL DEFAULT 0,
  numeric_value DECIMAL(28,8)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Classification master E, C, EN, D. Values are classifications, not assessment outcomes.
CREATE TABLE indicator_classification (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(12) NOT NULL,
  label_key_id BIGINT NOT NULL,
  FOREIGN KEY (label_key_id) REFERENCES translation_key (id),
  description_key_id BIGINT NOT NULL,
  FOREIGN KEY (description_key_id) REFERENCES translation_key (id),
  UNIQUE (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Indicator-specific classification and independent flags, on effective category variant. No classification inferred from question text.
CREATE TABLE indicator_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  pillar_entity_id BIGINT NOT NULL,
  FOREIGN KEY (pillar_entity_id) REFERENCES master_entity (id),
  classification_id BIGINT NOT NULL,
  FOREIGN KEY (classification_id) REFERENCES indicator_classification (id),
  is_critical BOOLEAN NOT NULL DEFAULT 0,
  assess_indicator BOOLEAN NOT NULL DEFAULT 1,
  include_in_pillar_grade BOOLEAN NOT NULL DEFAULT 0,
  include_in_overall_grade BOOLEAN NOT NULL DEFAULT 0,
  include_in_findings BOOLEAN NOT NULL DEFAULT 1,
  CHECK (assess_indicator=1 OR (include_in_pillar_grade=0 AND include_in_overall_grade=0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Approved adapter contract registry; endpoint reference is allowlisted; credentials remain external secrets.
CREATE TABLE api_contract (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(80) NOT NULL,
  version_code VARCHAR(80) NOT NULL,
  endpoint_reference VARCHAR(250) NOT NULL,
  status ENUM('DRAFT','APPROVED','RETIRED') NOT NULL DEFAULT 'DRAFT',
  UNIQUE (code,version_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Version-specific external data point metadata; path is a locator, not serialized content. Actual contract pending.
CREATE TABLE data_point_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  data_type ENUM('TEXT','INTEGER','DECIMAL','DATE','DATETIME','BOOLEAN','ARRAY','OBJECT') NOT NULL,
  api_contract_status ENUM('UNCONFIRMED','APPROVED') NOT NULL DEFAULT 'UNCONFIRMED',
  api_contract_id BIGINT,
  FOREIGN KEY (api_contract_id) REFERENCES api_contract (id),
  api_path VARCHAR(500),
  profile_column VARCHAR(80),
  record_identity_note TEXT,
  source_meaning TEXT,
  period_basis VARCHAR(80)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Named scalar or nested/list attributes within a data point. Type/path candidates must be agreed before real integration.
CREATE TABLE data_point_attribute (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  data_point_definition_id BIGINT NOT NULL,
  attribute_code VARCHAR(100) NOT NULL,
  data_type ENUM('TEXT','INTEGER','DECIMAL','DATE','DATETIME','BOOLEAN','ACTIVITY','OPTION','ARRAY','OBJECT') NOT NULL,
  source_path VARCHAR(500),
  parent_attribute_id BIGINT,
  review_status ENUM('UNCONFIRMED','APPROVED') NOT NULL DEFAULT 'UNCONFIRMED',
  UNIQUE (data_point_definition_id,attribute_code),
  UNIQUE (data_point_definition_id,id),
  FOREIGN KEY (data_point_definition_id) REFERENCES data_point_definition (definition_id),
  FOREIGN KEY (data_point_definition_id,parent_attribute_id) REFERENCES data_point_attribute (data_point_definition_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Field-to-data-point mapping with attribute and role context. Resolve data-point variant by category; verify named attribute and approved source selection.
CREATE TABLE field_source_mapping (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  field_definition_id BIGINT NOT NULL,
  data_point_entity_id BIGINT NOT NULL,
  attribute_code VARCHAR(100),
  source_role_entity_id BIGINT,
  precedence INT NOT NULL DEFAULT 1,
  review_status ENUM('UNCONFIRMED','CANDIDATE','APPROVED') NOT NULL DEFAULT 'UNCONFIRMED',
  assessment_source ENUM('ORIGINAL','MANUAL','CONFIRMED','DERIVED','COMBINED'),
  fallback_policy ENUM('MANUAL','UNAVAILABLE','PENDING'),
  UNIQUE (field_definition_id,precedence),
  FOREIGN KEY (field_definition_id) REFERENCES field_definition (definition_id),
  FOREIGN KEY (data_point_entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (source_role_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Maps original upstream option codes to stable SDF response options. Configure only against approved API contract.
CREATE TABLE source_option_mapping (
  field_source_mapping_id BIGINT NOT NULL,
  source_option_code VARCHAR(160) NOT NULL,
  option_entity_id BIGINT NOT NULL,
  PRIMARY KEY (field_source_mapping_id,source_option_code),
  FOREIGN KEY (field_source_mapping_id) REFERENCES field_source_mapping (id),
  FOREIGN KEY (option_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Repeatable group prepopulation from list/object data point.
CREATE TABLE group_source_mapping (
  group_definition_id BIGINT NOT NULL,
  data_point_entity_id BIGINT NOT NULL,
  PRIMARY KEY (group_definition_id,data_point_entity_id),
  FOREIGN KEY (group_definition_id) REFERENCES group_definition (definition_id),
  FOREIGN KEY (data_point_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Activity-catalog selection, wing filter, typed fallback and integration review.
CREATE TABLE field_catalog (
  field_definition_id BIGINT NOT NULL,
  PRIMARY KEY (field_definition_id),
  FOREIGN KEY (field_definition_id) REFERENCES field_definition (definition_id),
  catalog_code VARCHAR(40) NOT NULL,
  wing_code VARCHAR(12),
  filter_field_entity_id BIGINT,
  FOREIGN KEY (filter_field_entity_id) REFERENCES master_entity (id),
  allow_typed_fallback BOOLEAN NOT NULL DEFAULT 0,
  contract_status ENUM('UNCONFIRMED','APPROVED') NOT NULL DEFAULT 'UNCONFIRMED'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Activity master definition by wing and external catalogue identity.
CREATE TABLE activity_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  wing_code VARCHAR(12) NOT NULL,
  external_activity_id VARCHAR(160),
  source_code VARCHAR(80) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Default activity records that must appear in a repeatable group.
CREATE TABLE group_default_activity (
  group_definition_id BIGINT NOT NULL,
  activity_entity_id BIGINT NOT NULL,
  display_order INT NOT NULL,
  PRIMARY KEY (group_definition_id,activity_entity_id),
  UNIQUE (group_definition_id,display_order),
  FOREIGN KEY (group_definition_id) REFERENCES group_definition (definition_id),
  FOREIGN KEY (activity_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Default records identified by a configured option, such as service centre type.
CREATE TABLE group_default_option (
  group_definition_id BIGINT NOT NULL,
  option_entity_id BIGINT NOT NULL,
  display_order INT NOT NULL,
  PRIMARY KEY (group_definition_id,option_entity_id),
  UNIQUE (group_definition_id,display_order),
  FOREIGN KEY (group_definition_id) REFERENCES group_definition (definition_id),
  FOREIGN KEY (option_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Field not applicable to specified activity identities.
CREATE TABLE field_activity_exclusion (
  field_definition_id BIGINT NOT NULL,
  activity_entity_id BIGINT NOT NULL,
  PRIMARY KEY (field_definition_id,activity_entity_id),
  FOREIGN KEY (field_definition_id) REFERENCES field_definition (definition_id),
  FOREIGN KEY (activity_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Reusable typed expression tree; every operand and condition is a row, not a serialized expression.
CREATE TABLE expression (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  configuration_version_id BIGINT NOT NULL,
  code VARCHAR(180) NOT NULL,
  result_type ENUM('BOOLEAN','NUMBER','TEXT','DATE','OPTION_SET','OUTCOME','ANY') NOT NULL,
  UNIQUE (configuration_version_id,code),
  UNIQUE (configuration_version_id,id),
  FOREIGN KEY (configuration_version_id) REFERENCES configuration_version (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Ordered nodes for nested logical/arithmetic comparisons, typed references and literals. Root uniqueness enforced; acyclicity, arity and type signatures checked at publication.
CREATE TABLE expression_node (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  expression_id BIGINT NOT NULL,
  parent_node_id BIGINT,
  position_no INT NOT NULL,
  node_kind ENUM('OPERATOR','REFERENCE','LITERAL','AGGREGATE','HISTORY') NOT NULL,
  operator_code VARCHAR(50),
  reference_type ENUM('FIELD','DATA_POINT','FORMULA','INDICATOR','PILLAR_GRADE','OVERALL_GRADE','OPTION','ACTIVITY','ENTITY_STATE','CYCLE_CONTEXT'),
  reference_entity_id BIGINT,
  reference_attribute_code VARCHAR(100),
  source_selector ENUM('EFFECTIVE','ORIGINAL','MANUAL','CONFIRMED','DERIVED'),
  record_scope ENUM('CURRENT_RECORD','UNIT','ALL_RECORDS'),
  literal_type ENUM('NUMBER','TEXT','DATE','DATETIME','BOOLEAN','OPTION','OUTCOME'),
  number_value DECIMAL(28,8),
  text_value TEXT,
  date_value DATE,
  datetime_value DATETIME(6),
  bool_value BOOLEAN,
  option_entity_id BIGINT,
  outcome_code VARCHAR(80),
  root_marker TINYINT GENERATED ALWAYS AS (CASE WHEN parent_node_id IS NULL THEN 1 ELSE NULL END) STORED,
  UNIQUE (expression_id,id),
  UNIQUE (expression_id,parent_node_id,position_no),
  UNIQUE (expression_id,root_marker),
  FOREIGN KEY (expression_id) REFERENCES expression (id),
  FOREIGN KEY (expression_id,parent_node_id) REFERENCES expression_node (expression_id,id),
  FOREIGN KEY (reference_entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (option_entity_id) REFERENCES master_entity (id),
  CHECK (position_no>=0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- List of option values for set membership or COUNT_MATCHING_OPTIONS.
CREATE TABLE expression_node_option (
  node_id BIGINT NOT NULL,
  option_entity_id BIGINT NOT NULL,
  PRIMARY KEY (node_id,option_entity_id),
  FOREIGN KEY (node_id) REFERENCES expression_node (id),
  FOREIGN KEY (option_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Aggregate scope, eligible population and filter columns. Nested filter conditions can be child expression nodes; explicit empty-set policy.
CREATE TABLE expression_aggregate (
  node_id BIGINT NOT NULL,
  PRIMARY KEY (node_id),
  FOREIGN KEY (node_id) REFERENCES expression_node (id),
  scope_code ENUM('ELIGIBLE_PILLARS','ELIGIBLE_INDICATORS','NAMED_ENTITIES','REPEATABLE_RECORDS','INPUT_LIST') NOT NULL,
  aggregate_code ENUM('COUNT','SUM','MIN','MAX','ANY','ALL','NONE','PROPORTION','DISTINCT_COUNT') NOT NULL,
  group_entity_id BIGINT,
  FOREIGN KEY (group_entity_id) REFERENCES master_entity (id),
  pillar_entity_id BIGINT,
  FOREIGN KEY (pillar_entity_id) REFERENCES master_entity (id),
  classification_id BIGINT,
  FOREIGN KEY (classification_id) REFERENCES indicator_classification (id),
  critical_filter BOOLEAN,
  outcome_filter VARCHAR(80),
  inclusion_filter ENUM('ANY','PILLAR_GRADE','OVERALL_GRADE','FINDINGS') NOT NULL DEFAULT 'ANY',
  empty_policy ENUM('UNKNOWN','ZERO','TRUE','FALSE') NOT NULL DEFAULT 'UNKNOWN'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Explicit named collection members for an aggregate.
CREATE TABLE expression_aggregate_member (
  node_id BIGINT NOT NULL,
  entity_id BIGINT NOT NULL,
  PRIMARY KEY (node_id,entity_id),
  FOREIGN KEY (node_id) REFERENCES expression_aggregate (node_id),
  FOREIGN KEY (entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Historical window; ordered child predicates represent sequence steps, one child for latest/consecutive/K-of-N. Scheduled missing cycles are not skipped.
CREATE TABLE expression_history (
  node_id BIGINT NOT NULL,
  PRIMARY KEY (node_id),
  FOREIGN KEY (node_id) REFERENCES expression_node (id),
  window_mode ENUM('LATEST','CONSECUTIVE','AT_LEAST_K_OF_N','SEQUENCE') NOT NULL,
  cycles_n INT NOT NULL,
  minimum_k INT,
  missing_cycle_policy ENUM('UNKNOWN','REQUIRE_REVIEW') NOT NULL DEFAULT 'UNKNOWN',
  comparability_policy ENUM('SAME_DEFINITION','APPROVED_COMPARABLE') NOT NULL DEFAULT 'SAME_DEFINITION',
  CHECK (cycles_n>0),
  CHECK (minimum_k IS NULL OR (minimum_k>0 AND minimum_k<=cycles_n))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Visibility, applicability and cross-field constraints reference a typed relational expression; review semantics must be explicit.
CREATE TABLE entity_condition (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  definition_id BIGINT NOT NULL,
  purpose ENUM('VISIBILITY','APPLICABILITY','REQUIRED','VALIDATION') NOT NULL,
  expression_id BIGINT NOT NULL,
  sequence_no INT NOT NULL DEFAULT 1,
  message_key_id BIGINT,
  FOREIGN KEY (message_key_id) REFERENCES translation_key (id),
  unknown_policy ENUM('PENDING','HIDE','SHOW','REQUIRE_REVIEW') NOT NULL DEFAULT 'REQUIRE_REVIEW',
  UNIQUE (definition_id,purpose,sequence_no),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  FOREIGN KEY (expression_id) REFERENCES expression (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Derived value points to target field and ordered expression tree. Seed seven defined calculations only.
CREATE TABLE formula_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  target_field_entity_id BIGINT NOT NULL,
  FOREIGN KEY (target_field_entity_id) REFERENCES master_entity (id),
  expression_id BIGINT NOT NULL,
  FOREIGN KEY (expression_id) REFERENCES expression (id),
  missing_policy ENUM('UNKNOWN_IF_REQUIRED_INPUT_MISSING','EXCLUDE_NOT_APPLICABLE') NOT NULL DEFAULT 'UNKNOWN_IF_REQUIRED_INPUT_MISSING',
  zero_denominator_policy ENUM('UNKNOWN','ZERO') NOT NULL DEFAULT 'UNKNOWN'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Explicit many-to-many input mapping for indicators. Sources may be fields, data points or formulas.
CREATE TABLE indicator_input (
  indicator_definition_id BIGINT NOT NULL,
  input_entity_id BIGINT NOT NULL,
  sequence_no INT NOT NULL,
  source_selector ENUM('EFFECTIVE','ORIGINAL','MANUAL','CONFIRMED','DERIVED') NOT NULL DEFAULT 'EFFECTIVE',
  active BOOLEAN NOT NULL DEFAULT 1,
  PRIMARY KEY (indicator_definition_id,input_entity_id,sequence_no),
  FOREIGN KEY (indicator_definition_id) REFERENCES indicator_definition (definition_id),
  FOREIGN KEY (input_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Reusable finding template; label/help keys in entity_definition.
CREATE TABLE finding_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  finding_type ENUM('STRENGTH','GAP','CONTEXT') NOT NULL,
  priority_code VARCHAR(40)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Reusable recommendation template with proposed responsibility and timeframe.
CREATE TABLE recommendation_definition (
  definition_id BIGINT NOT NULL,
  PRIMARY KEY (definition_id),
  FOREIGN KEY (definition_id) REFERENCES entity_definition (id),
  responsible_level INT,
  timeframe_days INT,
  priority_code VARCHAR(40)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Recommendations linked to finding templates; resolved by category.
CREATE TABLE finding_recommendation (
  finding_definition_id BIGINT NOT NULL,
  recommendation_entity_id BIGINT NOT NULL,
  display_order INT NOT NULL,
  PRIMARY KEY (finding_definition_id,recommendation_entity_id),
  FOREIGN KEY (finding_definition_id) REFERENCES finding_definition (definition_id),
  FOREIGN KEY (recommendation_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- One rule, typed condition expression, explicit outcome and priority. Separate rule rows only when categories require different logic. No policy rules seeded.
CREATE TABLE rule_definition (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  configuration_version_id BIGINT NOT NULL,
  stable_code VARCHAR(120) NOT NULL,
  stage ENUM('APPLICABILITY','DERIVED','INDICATOR','PILLAR','OVERALL','FINDING','TRANSITION') NOT NULL,
  target_entity_id BIGINT,
  target_code VARCHAR(120) NOT NULL,
  priority INT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT 1,
  stop_on_match BOOLEAN NOT NULL DEFAULT 1,
  condition_expression_id BIGINT NOT NULL,
  explanation_key_id BIGINT,
  FOREIGN KEY (explanation_key_id) REFERENCES translation_key (id),
  outcome_code VARCHAR(80),
  outcome_number DECIMAL(28,8),
  finding_entity_id BIGINT,
  target_category_id BIGINT,
  UNIQUE (configuration_version_id,stable_code),
  UNIQUE (configuration_version_id,id),
  FOREIGN KEY (configuration_version_id) REFERENCES configuration_version (id),
  FOREIGN KEY (configuration_version_id,condition_expression_id) REFERENCES expression (configuration_version_id,id),
  FOREIGN KEY (target_entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (finding_entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (target_category_id) REFERENCES category (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Categories for which a rule is enabled. Per-category target/priority uniqueness validated before publication.
CREATE TABLE rule_category_applicability (
  configuration_version_id BIGINT NOT NULL,
  rule_id BIGINT NOT NULL,
  category_id BIGINT NOT NULL,
  PRIMARY KEY (configuration_version_id,rule_id,category_id),
  FOREIGN KEY (configuration_version_id,rule_id) REFERENCES rule_definition (configuration_version_id,id),
  FOREIGN KEY (category_id) REFERENCES category (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Multiple recommendations triggered by a rule.
CREATE TABLE rule_recommendation (
  rule_id BIGINT NOT NULL,
  recommendation_entity_id BIGINT NOT NULL,
  PRIMARY KEY (rule_id,recommendation_entity_id),
  FOREIGN KEY (rule_id) REFERENCES rule_definition (id),
  FOREIGN KEY (recommendation_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Assessment period, submission window, status and explicit typed cycle policies.
CREATE TABLE assessment_cycle (AssessmentCycleID BIGINT PRIMARY KEY AUTO_INCREMENT, name VARCHAR(200) NOT NULL, reference_start DATE NOT NULL, reference_end DATE NOT NULL, opens_at DATETIME(6) NOT NULL, closes_at DATETIME(6) NOT NULL, timezone VARCHAR(80) NOT NULL, status ENUM('DRAFT','PREPARED','OPEN','CLOSED','ARCHIVED') NOT NULL, frequency_code VARCHAR(40) NOT NULL, finalisation_mode ENUM('MANUAL_APPROVAL','AUTOMATIC') NOT NULL DEFAULT 'MANUAL_APPROVAL', carry_forward_enabled BOOLEAN NOT NULL DEFAULT FALSE, lock_version INT NOT NULL DEFAULT 0, CHECK(reference_start<=reference_end), CHECK(opens_at<closes_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Per-cycle category framework binding.
CREATE TABLE cycle_framework (cycle_id BIGINT NOT NULL, category_id BIGINT NOT NULL, version_id BIGINT NOT NULL, PRIMARY KEY(cycle_id,category_id), FOREIGN KEY(cycle_id) REFERENCES assessment_cycle(AssessmentCycleID), FOREIGN KEY(category_id) REFERENCES category(id), FOREIGN KEY(version_id,category_id) REFERENCES framework_version(id,category_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Explicit whitelist of fields eligible for carry-forward; no historical value becomes current evidence without reconfirmation.
CREATE TABLE cycle_carry_forward_field (
  cycle_id BIGINT NOT NULL,
  category_id BIGINT NOT NULL,
  field_entity_id BIGINT NOT NULL,
  require_reconfirmation BOOLEAN NOT NULL DEFAULT 1,
  PRIMARY KEY (cycle_id,category_id,field_entity_id),
  FOREIGN KEY (cycle_id,category_id) REFERENCES cycle_framework (cycle_id,category_id),
  FOREIGN KEY (field_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Stable organisational identity across cycles.
CREATE TABLE stable_unit (id BIGINT PRIMARY KEY AUTO_INCREMENT, source_key VARCHAR(160) NOT NULL UNIQUE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Maps alternate/historical Sai Connect identifiers to a stable unit.
CREATE TABLE unit_crosswalk (source_key VARCHAR(160) PRIMARY KEY, unit_id BIGINT NOT NULL, FOREIGN KEY(unit_id) REFERENCES stable_unit(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Single cycle-specific organisational hierarchy; preserves parent, name, category and coverage.
CREATE TABLE organisation_snapshot (AssessmentCycleID BIGINT NOT NULL, AdminLevelID INT NOT NULL, LocaleID BIGINT NOT NULL, ParentAdminLevelID INT, ParentLocaleID BIGINT, unit_id BIGINT NOT NULL, name VARCHAR(255) NOT NULL, category_id BIGINT, selected BOOLEAN NOT NULL DEFAULT FALSE, captured_at DATETIME(6) NOT NULL, PRIMARY KEY(AssessmentCycleID,AdminLevelID,LocaleID), UNIQUE(AssessmentCycleID,unit_id), FOREIGN KEY(AssessmentCycleID) REFERENCES assessment_cycle(AssessmentCycleID), FOREIGN KEY(AssessmentCycleID,ParentAdminLevelID,ParentLocaleID) REFERENCES organisation_snapshot(AssessmentCycleID,AdminLevelID,LocaleID), FOREIGN KEY(unit_id) REFERENCES stable_unit(id), FOREIGN KEY(category_id) REFERENCES category(id), CHECK((ParentAdminLevelID IS NULL)=(ParentLocaleID IS NULL))) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Application user identified by external authenticated subject.
CREATE TABLE app_user (id BIGINT PRIMARY KEY AUTO_INCREMENT, external_subject VARCHAR(180) NOT NULL UNIQUE, active BOOLEAN NOT NULL DEFAULT TRUE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Role master.
CREATE TABLE app_role (id BIGINT PRIMARY KEY AUTO_INCREMENT, code VARCHAR(100) NOT NULL UNIQUE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Role-to-permission mapping.
CREATE TABLE role_permission (role_id BIGINT NOT NULL, permission_code VARCHAR(120) NOT NULL, PRIMARY KEY(role_id,permission_code), FOREIGN KEY(role_id) REFERENCES app_role(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Time-bound user role and jurisdiction assignment.
CREATE TABLE user_scope (id BIGINT PRIMARY KEY AUTO_INCREMENT, user_id BIGINT NOT NULL, role_id BIGINT NOT NULL, unit_id BIGINT NOT NULL, valid_from DATETIME(6) NOT NULL, valid_to DATETIME(6), FOREIGN KEY(user_id) REFERENCES app_user(id), FOREIGN KEY(role_id) REFERENCES app_role(id), FOREIGN KEY(unit_id) REFERENCES stable_unit(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Unique assessment per selected unit and cycle; framework pin validated against snapshot and cycle binding.
CREATE TABLE assessment (id BIGINT PRIMARY KEY AUTO_INCREMENT, cycle_id BIGINT NOT NULL, unit_id BIGINT NOT NULL, version_id BIGINT NOT NULL, status ENUM('NOT_STARTED','IN_PROGRESS','SUBMITTED','ASSESSED','FINALISED','REOPENED') NOT NULL, UNIQUE(cycle_id,unit_id), FOREIGN KEY(cycle_id,unit_id) REFERENCES organisation_snapshot(AssessmentCycleID,unit_id), FOREIGN KEY(version_id) REFERENCES framework_version(id), INDEX(cycle_id,status)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Versioned draft and immutable frozen submission.
CREATE TABLE assessment_revision (id BIGINT PRIMARY KEY AUTO_INCREMENT, assessment_id BIGINT NOT NULL, revision_no INT NOT NULL, lock_version INT NOT NULL DEFAULT 0, status ENUM('DRAFT','FROZEN') NOT NULL, created_by BIGINT NOT NULL, created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), submitted_at DATETIME(6), reason TEXT, UNIQUE(assessment_id,revision_no), FOREIGN KEY(assessment_id) REFERENCES assessment(id), FOREIGN KEY(created_by) REFERENCES app_user(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- One root record per revision plus repeatable/nested record instances. Stable record keys support revisions; no array payloads.
CREATE TABLE assessment_record (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  revision_id BIGINT NOT NULL,
  group_entity_id BIGINT,
  parent_record_id BIGINT,
  record_key VARCHAR(100) NOT NULL,
  display_order INT NOT NULL DEFAULT 0,
  external_record_key VARCHAR(180),
  activity_entity_id BIGINT,
  default_option_entity_id BIGINT,
  is_root BOOLEAN NOT NULL DEFAULT 0,
  root_marker TINYINT GENERATED ALWAYS AS (CASE WHEN is_root=1 THEN 1 ELSE NULL END) STORED,
  UNIQUE (revision_id,root_marker),
  UNIQUE (revision_id,record_key),
  UNIQUE (revision_id,id),
  FOREIGN KEY (revision_id) REFERENCES assessment_revision (id),
  FOREIGN KEY (group_entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (revision_id,parent_record_id) REFERENCES assessment_record (revision_id,id),
  FOREIGN KEY (activity_entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (default_option_entity_id) REFERENCES master_entity (id),
  CHECK ((is_root=1 AND group_entity_id IS NULL AND parent_record_id IS NULL) OR (is_root=0 AND group_entity_id IS NOT NULL AND parent_record_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- API retrieval event with contract, period, status and digest; no raw serialized payload.
CREATE TABLE source_snapshot (id BIGINT PRIMARY KEY AUTO_INCREMENT, revision_id BIGINT NOT NULL, api_contract_id BIGINT NOT NULL, FOREIGN KEY(api_contract_id) REFERENCES api_contract(id), retrieved_at DATETIME(6) NOT NULL, status VARCHAR(40) NOT NULL, reference_start DATE, reference_end DATE, payload_hash CHAR(64), upstream_reference VARCHAR(255), error_code VARCHAR(80), FOREIGN KEY(revision_id) REFERENCES assessment_revision(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Availability and period of each requested data point in an API retrieval.
CREATE TABLE source_point_snapshot (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  snapshot_id BIGINT NOT NULL,
  data_point_entity_id BIGINT NOT NULL,
  data_point_definition_id BIGINT NOT NULL,
  FOREIGN KEY (data_point_definition_id) REFERENCES data_point_definition (definition_id),
  availability ENUM('AVAILABLE','MISSING','STALE','ERROR','NOT_APPLICABLE') NOT NULL,
  reference_start DATE,
  reference_end DATE,
  UNIQUE (snapshot_id,data_point_entity_id),
  FOREIGN KEY (snapshot_id) REFERENCES source_snapshot (id),
  FOREIGN KEY (data_point_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Scalar root or repeated/nested upstream record. Preserve source identity and ordering.
CREATE TABLE source_record (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  point_snapshot_id BIGINT NOT NULL,
  parent_record_id BIGINT,
  record_key VARCHAR(180) NOT NULL,
  external_record_id VARCHAR(180),
  collection_attribute_id BIGINT,
  FOREIGN KEY (collection_attribute_id) REFERENCES data_point_attribute (id),
  sequence_no INT NOT NULL,
  UNIQUE (point_snapshot_id,record_key),
  UNIQUE (point_snapshot_id,id),
  FOREIGN KEY (point_snapshot_id) REFERENCES source_point_snapshot (id),
  FOREIGN KEY (point_snapshot_id,parent_record_id) REFERENCES source_record (point_snapshot_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Original typed source attributes; scalar source uses attribute VALUE, lists use multiple rows. Distinguish explicit zero, unknown and empty lists via point availability and row presence.
CREATE TABLE source_value (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  source_record_id BIGINT NOT NULL,
  attribute_id BIGINT NOT NULL,
  FOREIGN KEY (attribute_id) REFERENCES data_point_attribute (id),
  item_no INT NOT NULL DEFAULT 1,
  value_state ENUM('KNOWN','UNKNOWN','NOT_APPLICABLE') NOT NULL,
  value_type ENUM('TEXT','INTEGER','DECIMAL','DATE','DATETIME','BOOLEAN'),
  text_value TEXT,
  integer_value BIGINT,
  decimal_value DECIMAL(28,8),
  date_value DATE,
  datetime_value DATETIME(6),
  boolean_value BOOLEAN,
  CHECK ((value_type IS NULL AND text_value IS NULL AND integer_value IS NULL AND decimal_value IS NULL AND date_value IS NULL AND datetime_value IS NULL AND boolean_value IS NULL) OR (value_type IS NOT NULL AND ((text_value IS NOT NULL)+(integer_value IS NOT NULL)+(decimal_value IS NOT NULL)+(date_value IS NOT NULL)+(datetime_value IS NOT NULL)+(boolean_value IS NOT NULL))=1 AND ((value_type='TEXT' AND text_value IS NOT NULL) OR (value_type='INTEGER' AND integer_value IS NOT NULL) OR (value_type='DECIMAL' AND decimal_value IS NOT NULL) OR (value_type='DATE' AND date_value IS NOT NULL) OR (value_type='DATETIME' AND datetime_value IS NOT NULL) OR (value_type='BOOLEAN' AND boolean_value IS NOT NULL)))),
  UNIQUE (source_record_id,attribute_id,item_no),
  FOREIGN KEY (source_record_id) REFERENCES source_record (id),
  CHECK ((value_state='KNOWN')=(value_type IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- One effective answer per revision, record and field. Scalar values are typed columns; select answers in child tables. Unknown is distinct from zero.
CREATE TABLE response (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  revision_id BIGINT NOT NULL,
  record_id BIGINT NOT NULL,
  field_id BIGINT NOT NULL,
  state ENUM('KNOWN','UNKNOWN','NOT_APPLICABLE','UNANSWERED') NOT NULL,
  value_type ENUM('TEXT','INTEGER','DECIMAL','DATE','DATETIME','BOOLEAN'),
  text_value TEXT,
  integer_value BIGINT,
  decimal_value DECIMAL(28,8),
  date_value DATE,
  datetime_value DATETIME(6),
  boolean_value BOOLEAN,
  CHECK ((value_type IS NULL AND text_value IS NULL AND integer_value IS NULL AND decimal_value IS NULL AND date_value IS NULL AND datetime_value IS NULL AND boolean_value IS NULL) OR (value_type IS NOT NULL AND ((text_value IS NOT NULL)+(integer_value IS NOT NULL)+(decimal_value IS NOT NULL)+(date_value IS NOT NULL)+(datetime_value IS NOT NULL)+(boolean_value IS NOT NULL))=1 AND ((value_type='TEXT' AND text_value IS NOT NULL) OR (value_type='INTEGER' AND integer_value IS NOT NULL) OR (value_type='DECIMAL' AND decimal_value IS NOT NULL) OR (value_type='DATE' AND date_value IS NOT NULL) OR (value_type='DATETIME' AND datetime_value IS NOT NULL) OR (value_type='BOOLEAN' AND boolean_value IS NOT NULL)))),
  entry_source ENUM('MANUAL','ORIGINAL','CONFIRMED','DERIVED','CARRIED_FORWARD'),
  updated_by BIGINT,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE (revision_id,record_id,field_id),
  FOREIGN KEY (revision_id,record_id) REFERENCES assessment_record (revision_id,id),
  FOREIGN KEY (field_id) REFERENCES master_entity (id),
  FOREIGN KEY (updated_by) REFERENCES app_user (id),
  CHECK (state='KNOWN' OR value_type IS NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- One selected option per row, including other text where allowed. Validate belongs to effective field and category.
CREATE TABLE response_option (
  response_id BIGINT NOT NULL,
  option_entity_id BIGINT NOT NULL,
  selection_order INT NOT NULL,
  other_text TEXT,
  PRIMARY KEY (response_id,option_entity_id),
  UNIQUE (response_id,selection_order),
  FOREIGN KEY (response_id) REFERENCES response (id),
  FOREIGN KEY (option_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Activity-catalog selection or typed fallback; external label frozen for display.
CREATE TABLE response_activity (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  response_id BIGINT NOT NULL,
  selection_order INT NOT NULL,
  activity_entity_id BIGINT,
  external_activity_id VARCHAR(160),
  external_label TEXT,
  typed_label TEXT,
  UNIQUE (response_id,selection_order),
  FOREIGN KEY (response_id) REFERENCES response (id),
  CHECK (((activity_entity_id IS NOT NULL)+(external_activity_id IS NOT NULL)+(typed_label IS NOT NULL))=1),
  FOREIGN KEY (activity_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Exact retrieved source values considered for each response; original source preserved independently from corrected answer.
CREATE TABLE response_source_value (
  response_id BIGINT NOT NULL,
  source_value_id BIGINT NOT NULL,
  usage_code ENUM('ORIGINAL','CONFIRMED','DERIVED','INPUT') NOT NULL,
  PRIMARY KEY (response_id,source_value_id,usage_code),
  FOREIGN KEY (response_id) REFERENCES response (id),
  FOREIGN KEY (source_value_id) REFERENCES source_value (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Who confirmed/corrected an answer, historical origin and formula reference.
CREATE TABLE response_provenance (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  response_id BIGINT NOT NULL,
  provenance_type ENUM('MANUAL','CONFIRMED','CORRECTION','CARRIED_FORWARD','FORMULA') NOT NULL,
  actor_id BIGINT,
  prior_response_id BIGINT,
  formula_entity_id BIGINT,
  note TEXT,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (response_id) REFERENCES response (id),
  FOREIGN KEY (actor_id) REFERENCES app_user (id),
  FOREIGN KEY (prior_response_id) REFERENCES response (id),
  FOREIGN KEY (formula_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Evaluation attempt pinned to frozen revision and framework; at most one authoritative run per revision.
CREATE TABLE evaluation_run (id BIGINT PRIMARY KEY AUTO_INCREMENT, revision_id BIGINT NOT NULL, version_id BIGINT NOT NULL, engine_version VARCHAR(80) NOT NULL, status ENUM('QUEUED','PENDING','COMPLETE','ERROR') NOT NULL, authoritative BOOLEAN NOT NULL DEFAULT FALSE, reason TEXT, authoritative_revision_id BIGINT GENERATED ALWAYS AS (CASE WHEN authoritative=1 THEN revision_id ELSE NULL END) STORED, UNIQUE(authoritative_revision_id), created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), FOREIGN KEY(revision_id) REFERENCES assessment_revision(id), FOREIGN KEY(version_id) REFERENCES framework_version(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Append-only finalisation event; previous finalisations remain traceable. Validate assessment/revision/run ownership and authority atomically.
CREATE TABLE assessment_finalisation (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  assessment_id BIGINT NOT NULL,
  revision_id BIGINT NOT NULL,
  run_id BIGINT NOT NULL,
  actor_id BIGINT,
  reason TEXT,
  finalised_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE (run_id),
  FOREIGN KEY (assessment_id) REFERENCES assessment (id),
  FOREIGN KEY (revision_id) REFERENCES assessment_revision (id),
  FOREIGN KEY (run_id) REFERENCES evaluation_run (id),
  FOREIGN KEY (actor_id) REFERENCES app_user (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- One derived/indicator/pillar/overall result per target in a run, with typed value and outcome. Pending is not a grade.
CREATE TABLE evaluation_result (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  run_id BIGINT NOT NULL,
  stage ENUM('APPLICABILITY','DERIVED','INDICATOR','PILLAR','OVERALL','FINDING','TRANSITION') NOT NULL,
  target_entity_id BIGINT,
  target_code VARCHAR(120) NOT NULL,
  outcome VARCHAR(80),
  result_state ENUM('KNOWN','UNKNOWN','NOT_APPLICABLE','NOT_GRADED','PENDING') NOT NULL,
  value_type ENUM('TEXT','INTEGER','DECIMAL','DATE','DATETIME','BOOLEAN'),
  text_value TEXT,
  integer_value BIGINT,
  decimal_value DECIMAL(28,8),
  date_value DATE,
  datetime_value DATETIME(6),
  boolean_value BOOLEAN,
  CHECK ((value_type IS NULL AND text_value IS NULL AND integer_value IS NULL AND decimal_value IS NULL AND date_value IS NULL AND datetime_value IS NULL AND boolean_value IS NULL) OR (value_type IS NOT NULL AND ((text_value IS NOT NULL)+(integer_value IS NOT NULL)+(decimal_value IS NOT NULL)+(date_value IS NOT NULL)+(datetime_value IS NOT NULL)+(boolean_value IS NOT NULL))=1 AND ((value_type='TEXT' AND text_value IS NOT NULL) OR (value_type='INTEGER' AND integer_value IS NOT NULL) OR (value_type='DECIMAL' AND decimal_value IS NOT NULL) OR (value_type='DATE' AND date_value IS NOT NULL) OR (value_type='DATETIME' AND datetime_value IS NOT NULL) OR (value_type='BOOLEAN' AND boolean_value IS NOT NULL)))),
  matched_rule_id BIGINT,
  explanation_key_id BIGINT,
  FOREIGN KEY (explanation_key_id) REFERENCES translation_key (id),
  UNIQUE (run_id,stage,target_code),
  FOREIGN KEY (run_id) REFERENCES evaluation_run (id),
  FOREIGN KEY (target_entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (matched_rule_id) REFERENCES rule_definition (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Condition-level trace, including historical cycle/record context. Node row identifies actual tested expression.
CREATE TABLE evaluation_trace (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  result_id BIGINT NOT NULL,
  rule_id BIGINT,
  node_id BIGINT NOT NULL,
  sequence_no INT NOT NULL,
  context_cycle_id BIGINT,
  context_record_id BIGINT,
  truth_value ENUM('TRUE','FALSE','UNKNOWN','NOT_EVALUATED'),
  value_type ENUM('TEXT','INTEGER','DECIMAL','DATE','DATETIME','BOOLEAN'),
  text_value TEXT,
  integer_value BIGINT,
  decimal_value DECIMAL(28,8),
  date_value DATE,
  datetime_value DATETIME(6),
  boolean_value BOOLEAN,
  CHECK ((value_type IS NULL AND text_value IS NULL AND integer_value IS NULL AND decimal_value IS NULL AND date_value IS NULL AND datetime_value IS NULL AND boolean_value IS NULL) OR (value_type IS NOT NULL AND ((text_value IS NOT NULL)+(integer_value IS NOT NULL)+(decimal_value IS NOT NULL)+(date_value IS NOT NULL)+(datetime_value IS NOT NULL)+(boolean_value IS NOT NULL))=1 AND ((value_type='TEXT' AND text_value IS NOT NULL) OR (value_type='INTEGER' AND integer_value IS NOT NULL) OR (value_type='DECIMAL' AND decimal_value IS NOT NULL) OR (value_type='DATE' AND date_value IS NOT NULL) OR (value_type='DATETIME' AND datetime_value IS NOT NULL) OR (value_type='BOOLEAN' AND boolean_value IS NOT NULL)))),
  reason_code VARCHAR(80),
  reason_text TEXT,
  UNIQUE (result_id,sequence_no),
  FOREIGN KEY (result_id) REFERENCES evaluation_result (id),
  FOREIGN KEY (rule_id) REFERENCES rule_definition (id),
  FOREIGN KEY (node_id) REFERENCES expression_node (id),
  FOREIGN KEY (context_cycle_id) REFERENCES assessment_cycle (AssessmentCycleID),
  FOREIGN KEY (context_record_id) REFERENCES assessment_record (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Trace/result links to exact frozen answers, retrieved values or historical results.
CREATE TABLE evaluation_evidence (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  result_id BIGINT NOT NULL,
  trace_id BIGINT,
  response_id BIGINT,
  source_value_id BIGINT,
  prior_result_id BIGINT,
  evidence_role VARCHAR(80) NOT NULL,
  FOREIGN KEY (result_id) REFERENCES evaluation_result (id),
  FOREIGN KEY (trace_id) REFERENCES evaluation_trace (id),
  FOREIGN KEY (response_id) REFERENCES response (id),
  FOREIGN KEY (source_value_id) REFERENCES source_value (id),
  FOREIGN KEY (prior_result_id) REFERENCES evaluation_result (id),
  CHECK (((response_id IS NOT NULL)+(source_value_id IS NOT NULL)+(prior_result_id IS NOT NULL))=1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- A generated developmental finding linked to rule and evidence.
CREATE TABLE finding (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  run_id BIGINT NOT NULL,
  rule_id BIGINT NOT NULL,
  finding_entity_id BIGINT NOT NULL,
  result_id BIGINT,
  priority_code VARCHAR(40),
  message_key_id BIGINT,
  FOREIGN KEY (message_key_id) REFERENCES translation_key (id),
  note TEXT,
  FOREIGN KEY (run_id) REFERENCES evaluation_run (id),
  FOREIGN KEY (rule_id) REFERENCES rule_definition (id),
  FOREIGN KEY (finding_entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (result_id) REFERENCES evaluation_result (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Recommendations associated with an actual generated finding.
CREATE TABLE finding_action (
  finding_id BIGINT NOT NULL,
  recommendation_entity_id BIGINT NOT NULL,
  PRIMARY KEY (finding_id,recommendation_entity_id),
  FOREIGN KEY (finding_id) REFERENCES finding (id),
  FOREIGN KEY (recommendation_entity_id) REFERENCES master_entity (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Action plan record, assignment, due date and carry-forward link.
CREATE TABLE intervention (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  unit_id BIGINT NOT NULL,
  finding_id BIGINT NOT NULL,
  recommendation_entity_id BIGINT,
  responsible_level INT,
  responsible_user_id BIGINT,
  status VARCHAR(40) NOT NULL,
  priority_code VARCHAR(40),
  due_date DATE,
  action_text TEXT,
  carried_from_id BIGINT,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (unit_id) REFERENCES stable_unit (id),
  FOREIGN KEY (finding_id) REFERENCES finding (id),
  FOREIGN KEY (recommendation_entity_id) REFERENCES master_entity (id),
  FOREIGN KEY (responsible_user_id) REFERENCES app_user (id),
  FOREIGN KEY (carried_from_id) REFERENCES intervention (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Append-only progress updates.
CREATE TABLE intervention_update (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  intervention_id BIGINT NOT NULL,
  actor_id BIGINT NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  status VARCHAR(40) NOT NULL,
  progress_note TEXT NOT NULL,
  next_action TEXT,
  revised_due_date DATE,
  FOREIGN KEY (intervention_id) REFERENCES intervention (id),
  FOREIGN KEY (actor_id) REFERENCES app_user (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Separate eligibility result for target category, with rule and evaluation result references.
CREATE TABLE transition_result (id BIGINT PRIMARY KEY AUTO_INCREMENT, run_id BIGINT NOT NULL, target_category_id BIGINT NOT NULL, outcome VARCHAR(80) NOT NULL, rule_id BIGINT, result_id BIGINT, explanation_key_id BIGINT, FOREIGN KEY(rule_id) REFERENCES rule_definition(id), FOREIGN KEY(result_id) REFERENCES evaluation_result(id), FOREIGN KEY(explanation_key_id) REFERENCES translation_key(id), FOREIGN KEY(run_id) REFERENCES evaluation_run(id), FOREIGN KEY(target_category_id) REFERENCES category(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Current or historical result records supporting category eligibility.
CREATE TABLE transition_evidence (
  transition_id BIGINT NOT NULL,
  evaluation_result_id BIGINT NOT NULL,
  PRIMARY KEY (transition_id,evaluation_result_id),
  FOREIGN KEY (transition_id) REFERENCES transition_result (id),
  FOREIGN KEY (evaluation_result_id) REFERENCES evaluation_result (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Authorised decision, effective date and Sai Connect reference; no automatic category change.
CREATE TABLE transition_decision (id BIGINT PRIMARY KEY AUTO_INCREMENT, transition_id BIGINT NOT NULL, actor_id BIGINT NOT NULL, decision VARCHAR(80) NOT NULL, reason TEXT NOT NULL, effective_date DATE, source_reference VARCHAR(180), decided_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), FOREIGN KEY(transition_id) REFERENCES transition_result(id), FOREIGN KEY(actor_id) REFERENCES app_user(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Approval record and relational-content hash.
CREATE TABLE publication_approval (id BIGINT PRIMARY KEY AUTO_INCREMENT, object_type VARCHAR(50) NOT NULL, object_id BIGINT NOT NULL, actor_id BIGINT NOT NULL, decision VARCHAR(40) NOT NULL, content_hash CHAR(64) NOT NULL, reason TEXT, created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), FOREIGN KEY(actor_id) REFERENCES app_user(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Append-only audit event header with object and request identity.
CREATE TABLE audit_event (id BIGINT PRIMARY KEY AUTO_INCREMENT, actor_id BIGINT, action_code VARCHAR(100) NOT NULL, object_type VARCHAR(60) NOT NULL, object_id VARCHAR(120) NOT NULL, request_id VARCHAR(100), reason TEXT, outcome_code VARCHAR(80), created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6), FOREIGN KEY(actor_id) REFERENCES app_user(id), INDEX(object_type,object_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Field-level before/after audit changes; one changed column per row, including inserted/deleted child rows. No serialized snapshots.
CREATE TABLE audit_event_change (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT NOT NULL,
  table_name VARCHAR(80) NOT NULL,
  row_reference VARCHAR(250) NOT NULL,
  column_name VARCHAR(80) NOT NULL,
  operation ENUM('INSERT','UPDATE','DELETE') NOT NULL,
  old_type ENUM('TEXT','INTEGER','DECIMAL','DATE','DATETIME','BOOLEAN','REFERENCE'),
  old_text TEXT,
  old_number DECIMAL(28,8),
  old_date DATE,
  old_datetime DATETIME(6),
  old_boolean BOOLEAN,
  new_type ENUM('TEXT','INTEGER','DECIMAL','DATE','DATETIME','BOOLEAN','REFERENCE'),
  new_text TEXT,
  new_number DECIMAL(28,8),
  new_date DATE,
  new_datetime DATETIME(6),
  new_boolean BOOLEAN,
  FOREIGN KEY (event_id) REFERENCES audit_event (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- One client operation key and request hash with typed replay result.
CREATE TABLE idempotency_record (actor_id BIGINT NOT NULL, operation VARCHAR(100) NOT NULL, request_key VARCHAR(120) NOT NULL, request_hash CHAR(64) NOT NULL, response_status SMALLINT, resource_type VARCHAR(60), resource_id BIGINT, revision_no INT, result_id BIGINT, completed_at DATETIME(6), PRIMARY KEY(actor_id,operation,request_key), FOREIGN KEY(actor_id) REFERENCES app_user(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- Evaluation job queue with retry metadata.
CREATE TABLE evaluation_job (id BIGINT PRIMARY KEY AUTO_INCREMENT, run_id BIGINT NOT NULL UNIQUE, status VARCHAR(40) NOT NULL, attempts INT NOT NULL DEFAULT 0, available_at DATETIME(6) NOT NULL, FOREIGN KEY(run_id) REFERENCES evaluation_run(id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;
