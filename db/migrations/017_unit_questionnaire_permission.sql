-- Existing unit assignments keep their assigned people, jurisdiction and active status.
INSERT INTO audit_event(object_type,object_id,action_code,request_id,operation_detail,details)
SELECT 'SAI_RULE',CAST(id AS CHAR),'Modified','017_unit_questionnaire_permission',name,
  JSON_OBJECT('scopeKind',scope_kind,'before',JSON_OBJECT('canFill',can_fill,'canView',can_view,'revision',revision),
    'after',JSON_OBJECT('canFill',1,'canView',0,'revision',revision+1))
FROM sai_permission_rule WHERE scope_kind='unit' AND (can_fill<>1 OR can_view<>0);

UPDATE sai_permission_rule SET can_fill=1,can_view=0,revision=revision+1
WHERE scope_kind='unit' AND (can_fill<>1 OR can_view<>0);
