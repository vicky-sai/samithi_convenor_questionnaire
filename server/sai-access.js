import { randomUUID } from 'node:crypto'
import { query, transaction } from './database.js'
import { checkedId, problem } from './organisation-source.js'
import {
  accessFeatures,
  scopeNames,
  validSaiId,
} from '../src/data/sai-access.js'

const positiveId = (v) => checkedId(v, 9007199254740991n)
const text = (v, max) =>
  typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max
const ruleSelect =
  'SELECT id,access_type AS accessType,source_type AS sourceType,source_id AS sourceId,name,scope_kind AS scopeKind,review_only AS reviewOnly,active,revision FROM sai_access_rule'

async function configuration(q) {
  const rules = await q(ruleSelect + ' ORDER BY access_type,name,source_id')
  const roles = await q(
    'SELECT id,portal_name AS name,portal_revision AS revision FROM app_role WHERE portal_name IS NOT NULL ORDER BY portal_name,id',
  )
  const features = await q(
    'SELECT p.role_id AS id,p.permission_code AS code FROM role_permission p JOIN app_role r ON r.id=p.role_id WHERE r.portal_name IS NOT NULL',
  )
  const admins = await q(
    'SELECT sai_id AS saiId,name,active,revision FROM sai_admin_profile ORDER BY name,sai_id',
  )
  const assignments = await q(
    'SELECT sai_id AS saiId,role_id AS roleId FROM sai_admin_role',
  )
  return {
    rules,
    roles: roles.map((r) => ({
      ...r,
      features: features.filter((f) => f.id === r.id).map((f) => f.code),
    })),
    admins: admins.map((a) => ({
      ...a,
      roleIds: assignments
        .filter((r) => r.saiId === a.saiId)
        .map((r) => r.roleId),
    })),
  }
}

function updated(result) {
  if (!result.affectedRows)
    throw problem(409, 'This entry changed. Reload its latest settings.')
}

export async function manageSaiAccess(profile, body) {
  if (!profile.rights.includes('users'))
    throw problem(403, 'Account management permission is required.')
  if (body.action === 'accessConfiguration')
    return transaction(configuration, true)
  const item = body.item || {}
  if (!text(item.name, body.action === 'saveAccessRole' ? 120 : 160))
    throw problem(400, 'Enter a valid name.')
  const name = item.name.trim()
  try {
    return await transaction(async (q) => {
      let objectId
      if (body.action === 'saveAccessRule') {
        if (
          !['respondent', 'viewer'].includes(item.accessType) ||
          !['designation', 'customRole'].includes(item.sourceType) ||
          !positiveId(item.sourceId) ||
          !Object.hasOwn(scopeNames, item.scopeKind) ||
          typeof item.active !== 'boolean' ||
          (item.accessType === 'respondent'
            ? item.sourceType !== 'designation' || item.scopeKind !== 'unit'
            : item.scopeKind === 'unit')
        )
          throw problem(
            400,
            'Choose a valid source ID and scope for this user type.',
          )
        const values = [
          item.accessType,
          item.sourceType,
          item.sourceId,
          name,
          item.scopeKind,
          item.active,
        ]
        if (item.id) {
          updated(
            await q(
              'UPDATE sai_access_rule SET access_type=?,source_type=?,source_id=?,name=?,scope_kind=?,active=?,revision=revision+1 WHERE id=? AND revision=?',
              [...values, item.id, item.revision],
            ),
          )
          objectId = item.id
        } else
          objectId = (
            await q(
              'INSERT INTO sai_access_rule(access_type,source_type,source_id,name,scope_kind,active) VALUES (?,?,?,?,?,?)',
              values,
            )
          ).insertId
      } else if (body.action === 'saveAccessRole') {
        if (
          !Array.isArray(item.features) ||
          !item.features.length ||
          item.features.some((f) => !Object.hasOwn(accessFeatures, f))
        )
          throw problem(400, 'Select at least one supported permission.')
        objectId = item.id
        if (objectId) {
          updated(
            await q(
              'UPDATE app_role SET portal_name=?,portal_revision=portal_revision+1 WHERE id=? AND portal_name IS NOT NULL AND portal_revision=?',
              [name, objectId, item.revision],
            ),
          )
          await q('DELETE FROM role_permission WHERE role_id=?', [objectId])
        } else
          objectId = (
            await q('INSERT INTO app_role(code,portal_name) VALUES (?,?)', [
              'portal-' + randomUUID(),
              name,
            ])
          ).insertId
        for (const feature of new Set(item.features))
          await q(
            'INSERT INTO role_permission(role_id,permission_code) VALUES (?,?)',
            [objectId, feature],
          )
      } else if (body.action === 'saveAccessAdmin') {
        if (
          !validSaiId(item.saiId) ||
          typeof item.active !== 'boolean' ||
          !Array.isArray(item.roleIds) ||
          !item.roleIds.length ||
          item.roleIds.some((id) => !positiveId(id))
        )
          throw problem(
            400,
            'Enter a Sai Connect ID and assign at least one role.',
          )
        objectId = item.saiId.toUpperCase()
        if (item.revision != null) {
          updated(
            await q(
              'UPDATE sai_admin_profile SET name=?,active=?,revision=revision+1 WHERE sai_id=? AND revision=?',
              [name, item.active, objectId, item.revision],
            ),
          )
          await q('DELETE FROM sai_admin_role WHERE sai_id=?', [objectId])
        } else
          await q(
            'INSERT INTO sai_admin_profile(sai_id,name,active) VALUES (?,?,?)',
            [objectId, name, item.active],
          )
        for (const id of new Set(item.roleIds)) {
          const result = await q(
            'INSERT INTO sai_admin_role(sai_id,role_id) SELECT ?,id FROM app_role WHERE id=? AND portal_name IS NOT NULL',
            [objectId, id],
          )
          if (!result.affectedRows)
            throw problem(400, 'Select an existing portal role.')
        }
      } else throw problem(400, 'Unknown access configuration action.')
      await q(
        `INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail)
        SELECT id,'ACCESS',?,?,? FROM app_user WHERE external_subject=?`,
        [String(objectId), body.action, name, profile.phone],
      )
      return configuration(q)
    })
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY')
      throw problem(409, 'An entry with these identifiers already exists.')
    throw e
  }
}

// Only consume a member returned server-to-server after identity verification.
export function saiMember(body) {
  const d = body?.Data
  if (
    body?.Success !== true ||
    !d ||
    !positiveId(d.MemberID) ||
    !validSaiId(d.SaiConnectID) ||
    !/^\d{10}$/.test(d.RegisteredMobile) ||
    !text(d.MemberName, 160) ||
    !Array.isArray(d.Designations) ||
    !Array.isArray(d.CustomRoles)
  )
    throw problem(403, 'Sai Connect did not return a valid member.')
  const assignments = []
  for (const [list, sourceType, idKey] of [
    [d.Designations, 'designation', 'DesignationID'],
    [d.CustomRoles, 'customRole', 'CustomRoleID'],
  ]) {
    for (const entry of list) {
      const scope = entry?.Scope
      if (
        !positiveId(entry?.[idKey]) ||
        !checkedId(scope?.AdminLevelID, 2147483647n) ||
        !checkedId(scope?.LocaleID, 9223372036854775807n)
      )
        continue
      assignments.push({
        sourceType,
        sourceId: Number(entry[idKey]),
        key: 'sc:' + scope.AdminLevelID + ':' + scope.LocaleID,
      })
    }
  }
  return {
    memberId: String(d.MemberID),
    saiId: d.SaiConnectID.toUpperCase(),
    phone: d.RegisteredMobile,
    name: d.MemberName.trim(),
    assignments,
  }
}

export function matchedScopes(member, rules, hierarchy) {
  const byKey = new Map(hierarchy.map((r) => [r.key, r]))
  const respondent = new Map(),
    viewer = new Map()
  for (const assignment of member.assignments) {
    const node = byKey.get(assignment.key)
    if (!node || node.active === false) continue
    for (const rule of rules) {
      if (
        !rule.active ||
        rule.sourceType !== assignment.sourceType ||
        rule.sourceId !== assignment.sourceId ||
        rule.scopeKind !== node.kind
      )
        continue
      if (
        rule.accessType === 'respondent' &&
        node.kind === 'unit' &&
        assignment.sourceType === 'designation'
      )
        respondent.set(node.key, node)
      if (rule.accessType === 'viewer' && node.kind !== 'unit')
        viewer.set(node.key, node)
    }
  }
  return { respondent: [...respondent.values()], viewer: [...viewer.values()] }
}

export async function memberRights(member) {
  const rows = await query(
    `SELECT DISTINCT p.permission_code AS feature FROM sai_admin_profile a JOIN sai_admin_role ar ON ar.sai_id=a.sai_id
    JOIN role_permission p ON p.role_id=ar.role_id WHERE a.sai_id=? AND a.active=1`,
    [member.saiId],
  )
  return rows
    .map((r) => r.feature)
    .filter((f) => Object.hasOwn(accessFeatures, f))
}

export const accessRules = (review) =>
  query(ruleSelect + ' WHERE active=1 AND (review_only=0 OR ?=1)', [review])
