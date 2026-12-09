-- Run after 002 seed on a fresh MySQL database. Counts and zero-error diagnostics.

SELECT COUNT(*) AS json_column_count_expected_zero FROM information_schema.columns WHERE table_schema=DATABASE() AND DATA_TYPE='json';

SELECT 'translation_key' AS table_name, 1170 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=1170 THEN 'PASS' ELSE 'REVIEW' END AS result FROM translation_key;

SELECT 'language_locale' AS table_name, 13 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=13 THEN 'PASS' ELSE 'REVIEW' END AS result FROM language_locale;

SELECT 'translation_release' AS table_name, 1 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=1 THEN 'PASS' ELSE 'REVIEW' END AS result FROM translation_release;

SELECT 'translation_entry' AS table_name, 10662 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=10662 THEN 'PASS' ELSE 'REVIEW' END AS result FROM translation_entry;

SELECT 'category' AS table_name, 2 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=2 THEN 'PASS' ELSE 'REVIEW' END AS result FROM category;

SELECT 'framework' AS table_name, 2 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=2 THEN 'PASS' ELSE 'REVIEW' END AS result FROM framework;

SELECT 'master_entity' AS table_name, 1085 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=1085 THEN 'PASS' ELSE 'REVIEW' END AS result FROM master_entity;

SELECT 'configuration_version' AS table_name, 1 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=1 THEN 'PASS' ELSE 'REVIEW' END AS result FROM configuration_version;

SELECT 'framework_version' AS table_name, 2 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=2 THEN 'PASS' ELSE 'REVIEW' END AS result FROM framework_version;

SELECT 'entity_definition' AS table_name, 1085 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=1085 THEN 'PASS' ELSE 'REVIEW' END AS result FROM entity_definition;

SELECT 'entity_category_applicability' AS table_name, 2170 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=2170 THEN 'PASS' ELSE 'REVIEW' END AS result FROM entity_category_applicability;

SELECT 'section_definition' AS table_name, 3 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=3 THEN 'PASS' ELSE 'REVIEW' END AS result FROM section_definition;

SELECT 'pillar_definition' AS table_name, 9 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=9 THEN 'PASS' ELSE 'REVIEW' END AS result FROM pillar_definition;

SELECT 'question_definition' AS table_name, 96 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=96 THEN 'PASS' ELSE 'REVIEW' END AS result FROM question_definition;

SELECT 'group_definition' AS table_name, 58 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=58 THEN 'PASS' ELSE 'REVIEW' END AS result FROM group_definition;

SELECT 'field_definition' AS table_name, 292 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=292 THEN 'PASS' ELSE 'REVIEW' END AS result FROM field_definition;

SELECT 'option_definition' AS table_name, 559 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=559 THEN 'PASS' ELSE 'REVIEW' END AS result FROM option_definition;

SELECT 'indicator_classification' AS table_name, 4 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=4 THEN 'PASS' ELSE 'REVIEW' END AS result FROM indicator_classification;

SELECT 'data_point_definition' AS table_name, 52 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=52 THEN 'PASS' ELSE 'REVIEW' END AS result FROM data_point_definition;

SELECT 'data_point_attribute' AS table_name, 65 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=65 THEN 'PASS' ELSE 'REVIEW' END AS result FROM data_point_attribute;

SELECT 'field_source_mapping' AS table_name, 90 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=90 THEN 'PASS' ELSE 'REVIEW' END AS result FROM field_source_mapping;

SELECT 'group_source_mapping' AS table_name, 3 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=3 THEN 'PASS' ELSE 'REVIEW' END AS result FROM group_source_mapping;

SELECT 'field_catalog' AS table_name, 6 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=6 THEN 'PASS' ELSE 'REVIEW' END AS result FROM field_catalog;

SELECT 'activity_definition' AS table_name, 9 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=9 THEN 'PASS' ELSE 'REVIEW' END AS result FROM activity_definition;

SELECT 'group_default_activity' AS table_name, 9 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=9 THEN 'PASS' ELSE 'REVIEW' END AS result FROM group_default_activity;

SELECT 'group_default_option' AS table_name, 4 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=4 THEN 'PASS' ELSE 'REVIEW' END AS result FROM group_default_option;

SELECT 'field_activity_exclusion' AS table_name, 4 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=4 THEN 'PASS' ELSE 'REVIEW' END AS result FROM field_activity_exclusion;

SELECT 'expression' AS table_name, 43 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=43 THEN 'PASS' ELSE 'REVIEW' END AS result FROM expression;

SELECT 'expression_node' AS table_name, 155 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=155 THEN 'PASS' ELSE 'REVIEW' END AS result FROM expression_node;

SELECT 'expression_node_option' AS table_name, 27 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=27 THEN 'PASS' ELSE 'REVIEW' END AS result FROM expression_node_option;

SELECT 'entity_condition' AS table_name, 36 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=36 THEN 'PASS' ELSE 'REVIEW' END AS result FROM entity_condition;

SELECT 'formula_definition' AS table_name, 7 AS expected_rows, COUNT(*) AS actual_rows, CASE WHEN COUNT(*)=7 THEN 'PASS' ELSE 'REVIEW' END AS result FROM formula_definition;

SELECT c.code AS category, COUNT(*) AS entity_mappings, COUNT(DISTINCT a.definition_id) AS mapped_definitions FROM entity_category_applicability a JOIN category c ON c.id=a.category_id GROUP BY c.code;

SELECT m.entity_type,COUNT(*) AS entities FROM master_entity m GROUP BY m.entity_type;

SELECT l.code AS locale,COUNT(e.key_id) AS populated_draft, (SELECT COUNT(*) FROM translation_key)-COUNT(e.key_id) AS missing FROM language_locale l LEFT JOIN translation_entry e ON e.locale_code=l.code AND e.release_id=1 GROUP BY l.code;

SELECT code FROM indicator_classification ORDER BY id;

SELECT COUNT(*) AS missing_english_expected_zero FROM translation_key k LEFT JOIN translation_entry e ON e.key_id=k.id AND e.release_id=1 AND e.locale_code='en' WHERE e.key_id IS NULL;

SELECT COUNT(*) AS non_draft_frameworks_expected_zero FROM framework_version WHERE status<>'DRAFT';

SELECT COUNT(*) AS policy_rules_expected_zero FROM rule_definition;

SELECT COUNT(*) AS configured_indicators_expected_zero FROM indicator_definition;
