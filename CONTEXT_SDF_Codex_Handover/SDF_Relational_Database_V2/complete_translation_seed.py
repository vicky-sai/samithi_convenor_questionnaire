#!/usr/bin/env python3
"""Generate a draft-only SQL translation supplement after reviewing the CSV.
Usage: python complete_translation_seed.py translation_matrix.csv --output 004_translation_completion.sql
All 13 language cells must be populated by default. --allow-partial supports staged review.
No external service is called. The input matrix must preserve keys and English source hashes.
"""
import argparse,csv,hashlib,pathlib,sys
p=argparse.ArgumentParser();p.add_argument('matrix',type=pathlib.Path);p.add_argument('--output',type=pathlib.Path,default=pathlib.Path('004_translation_completion.sql'));p.add_argument('--allow-partial',action='store_true');a=p.parse_args()
with (pathlib.Path(__file__).resolve().parent/'english_source.csv').open(encoding='utf-8-sig',newline='') as baseline:
 C={row['key']:row for row in csv.DictReader(baseline)}
langs=['en','hi','bn','mr','te','ta','ml','kn','gu','pa','or','as','ne'];seen=set();data=[];missing=[]
with a.matrix.open(encoding='utf-8-sig',newline='') as f:
 r=csv.DictReader(f);expected=['key','context','source_hash']+langs
 if r.fieldnames!=expected:sys.exit('Invalid CSV headers. Preserve exact matrix columns.')
 for row in r:
  k=row['key']
  if k not in C or k in seen:sys.exit('Unknown or duplicate key: '+k)
  seen.add(k);source=C[k]['en'];h=hashlib.sha256(source.encode()).hexdigest()
  if row['en']!=source or row['source_hash']!=h:sys.exit('English source or hash changed: '+k)
  for l in langs[1:]:
   v=(row[l] or '').strip()
   if not v:missing.append((k,l));continue
   if v==source and not source.replace('–','').replace(' ','').isdigit():
    # Identical proper nouns may be intentionally shared, but report them for review.
    print(f'CHECK identical English/non-English: {k} {l}',file=sys.stderr)
   if '\x00' in v:sys.exit(f'NUL character in {k} {l}')
   data.append((k,l,v,h))
if seen!=set(C):sys.exit('Matrix omitted expected keys.')
if missing and not a.allow_partial:sys.exit(f'{len(missing)} translation cells missing. Complete the matrix or explicitly use --allow-partial for a draft-only supplement.')
if not data:sys.exit('No non-English translations to import.')
def s(x):return "'"+x.replace("'","''")+"'"
parts=['''-- Draft-only translation supplement; run after the questionnaire seed.
-- Does not approve, publish or enable locales. Do not run with --force.
SET NAMES utf8mb4;
SET @sdf_saved_mode=@@SESSION.sql_mode;
SET SESSION sql_mode='STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION,NO_BACKSLASH_ESCAPES';
DROP TEMPORARY TABLE IF EXISTS sdf_translation_patch;
CREATE TEMPORARY TABLE sdf_translation_patch(code VARCHAR(200) NOT NULL,locale_code VARCHAR(35) NOT NULL,content TEXT NOT NULL,source_hash CHAR(64) NOT NULL,PRIMARY KEY(code,locale_code)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;
''']
for i in range(0,len(data),200):parts.append('INSERT INTO sdf_translation_patch(code,locale_code,content,source_hash) VALUES\n'+',\n'.join('('+','.join(s(x) for x in row)+')' for row in data[i:i+200])+';')
parts.append('''
DELIMITER $$
CREATE PROCEDURE sdf_apply_translation_patch_v13()
BEGIN
 DECLARE rid BIGINT;
 DECLARE n BIGINT;
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
 START TRANSACTION;
 SELECT COUNT(*),MIN(v.translation_release_id) INTO n,rid FROM framework_version v JOIN framework f ON f.id=v.framework_id WHERE f.code IN ('SDF-SAMITHI','SDF-BHAJAN-MANDALI') AND v.version_no=1 AND v.status='DRAFT';
 IF n<>2 OR rid IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Expected both version 1 framework drafts'; END IF;
 IF (SELECT COUNT(*) FROM framework_version v JOIN framework f ON f.id=v.framework_id WHERE f.code IN ('SDF-SAMITHI','SDF-BHAJAN-MANDALI') AND v.version_no=1 AND v.translation_release_id=rid AND v.status='DRAFT')<>2 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Framework drafts have different releases'; END IF;
 IF NOT EXISTS (SELECT 1 FROM translation_release WHERE id=rid AND status='DRAFT') OR EXISTS (SELECT 1 FROM framework_version WHERE translation_release_id=rid AND status<>'DRAFT') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Cannot edit a non-draft or pinned release'; END IF;
 IF EXISTS (SELECT 1 FROM sdf_translation_patch p LEFT JOIN translation_key k ON k.code=p.code LEFT JOIN language_locale l ON l.code=p.locale_code LEFT JOIN translation_entry e ON e.key_id=k.id AND e.release_id=rid AND e.locale_code='en' WHERE k.id IS NULL OR l.code IS NULL OR e.key_id IS NULL OR e.source_hash<>p.source_hash OR SHA2(e.content,256)<>p.source_hash) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Unknown key/locale or stale English source'; END IF;
 IF EXISTS (SELECT 1 FROM sdf_translation_patch p JOIN translation_key k ON k.code=p.code JOIN translation_entry e ON e.key_id=k.id AND e.release_id=rid AND e.locale_code=p.locale_code WHERE e.status<>'DRAFT' AND (BINARY e.content<>BINARY p.content OR e.source_hash<>p.source_hash)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Refusing to change reviewed or approved translations'; END IF;
 UPDATE translation_entry e JOIN translation_key k ON k.id=e.key_id JOIN sdf_translation_patch p ON p.code=k.code AND p.locale_code=e.locale_code SET e.content=p.content,e.source_hash=p.source_hash WHERE e.release_id=rid AND e.status='DRAFT';
 INSERT INTO translation_entry(release_id,key_id,locale_code,content,source_hash,status)
 SELECT rid,k.id,p.locale_code,p.content,p.source_hash,'DRAFT' FROM sdf_translation_patch p JOIN translation_key k ON k.code=p.code LEFT JOIN translation_entry e ON e.release_id=rid AND e.key_id=k.id AND e.locale_code=p.locale_code WHERE e.key_id IS NULL;
 COMMIT;
 SELECT rid AS draft_release_id,locale_code,COUNT(*) AS translation_count FROM translation_entry WHERE release_id=rid GROUP BY locale_code ORDER BY locale_code;
END$$
DELIMITER ;
CALL sdf_apply_translation_patch_v13();
DROP PROCEDURE sdf_apply_translation_patch_v13;
DROP TEMPORARY TABLE sdf_translation_patch;
SET SESSION sql_mode=@sdf_saved_mode;
''')
a.output.write_text('\n\n'.join(parts),encoding='utf-8');print(f'Wrote {a.output}: {len(data)} draft translations; {len(missing)} missing.')
