-- An archived snapshot is listed under Archive. It stays linkable, and its links, units and history are unchanged.
ALTER TABLE organisation_capture ADD archived_at DATETIME(6) NULL;
