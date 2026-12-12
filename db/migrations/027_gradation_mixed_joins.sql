-- A grade rule's conditions can combine AND and OR, read AND first: conditions joined by AND
-- form a group, and the rule is met when every condition of any one group is met.
-- connector is the join before a condition; only rules joined 'mixed' store it.
ALTER TABLE grade_rule MODIFY join_mode ENUM('all','any','minimum','mixed') NOT NULL;
ALTER TABLE grade_condition ADD COLUMN connector ENUM('and','or') NULL AFTER position_no;
