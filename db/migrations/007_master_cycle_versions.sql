-- A cycle category can use the shared master's version. The category,
-- version/framework pair and assessment/cycle binding retain their own FKs.
ALTER TABLE cycle_framework DROP FOREIGN KEY fk_binding_framework_category;
