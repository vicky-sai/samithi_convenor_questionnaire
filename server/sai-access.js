import { memberCodesEnabled } from './config.js'
import { randomUUID } from 'node:crypto'
import {
  assignmentCatalogue,
  liveRoleCatalogue,
} from './sai-assignment-catalogue.js'
import { json, query, transaction } from './database.js'
import { checkedId, problem } from './organisation-source.js'
import {
  scopeNames,
  saiAdminLevelIds,
  normaliseSaiId,
  memberIdentifier,
  validRulePermission,
  assignmentPermission,
} from '../src/data/sai-access.js'
import { questionLanguages } from './question-languages.js'
import { adminPermissions, currentRights } from '../src/data/permissions.js'

const positiveId = (v) => checkedId(v, 9007199254740991n)
const levelPermissionMessage =
  'Mark each selected designation or role to fill and submit the questionnaire, view submissions and the submission tracker, or both.'
const text = (v, max) =>
  typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max
const ruleSelect =
  'SELECT id,name,scope_kind AS scopeKind,assignments,can_fill AS canFill,can_view AS canView,active,review_only AS reviewOnly,revision FROM sai_permission_rule'

const decodeRule = (row) => ({
  ...row,
  assignments: json(row.assignments),
  canFill: Boolean(row.canFill),
  canView: Boolean(row.canView),
})

async function configuration(q) {
  const rules = (
    await q(ruleSelect + ' WHERE review_only=? ORDER BY scope_kind,name,id', [
      !liveRoleCatalogue(),
    ])
  ).map(decodeRule)
  const ruleHistory =
    await q(`SELECT e.object_id AS ruleId, e.action_code AS action, e.operation_detail AS name,
    u.external_subject AS actor, e.created_at AS changedAt FROM audit_event e JOIN app_user u ON u.id=e.actor_id
    WHERE e.object_type='SAI_RULE' ORDER BY e.id DESC LIMIT 100`)
  const roles = await q(
    'SELECT id,portal_name AS name,portal_revision AS revision FROM app_role WHERE portal_name IS NOT NULL ORDER BY portal_name,id',
  )
  const features = await q(
    'SELECT p.role_id AS id,p.permission_code AS code FROM role_permission p JOIN app_role r ON r.id=p.role_id WHERE r.portal_name IS NOT NULL',
  )
  const assignedLanguages = await q('SELECT sai_id AS saiId, role_id AS roleId, locale_code AS locale FROM admin_role_translation_language ORDER BY locale_code')
  const admins = await q(
    'SELECT sai_id AS saiId,name,mobile,active,revision FROM sai_admin_profile ORDER BY name,sai_id',
  )
  const assignments = await q(
    'SELECT sai_id AS saiId,role_id AS roleId FROM sai_admin_role',
  )
  const languagesByAdmin = new Map()
  for (const { saiId, roleId, locale } of assignedLanguages) {
    if (!languagesByAdmin.has(saiId)) languagesByAdmin.set(saiId, {})
    const byRole = languagesByAdmin.get(saiId)
    byRole[roleId] ??= []
    byRole[roleId].push(locale)
  }
  return {
    rules,
    ruleHistory,
    defaultReview: !liveRoleCatalogue(),
    memberCodesEnabled: memberCodesEnabled() && liveRoleCatalogue(),
    roles: roles.map((r) => ({
      ...r,
      features: currentRights(
        features.filter((f) => f.id === r.id).map((f) => f.code),
      ).filter((code) => Object.hasOwn(adminPermissions, code)),
    })),
    admins: admins.map((a) => ({
      ...a,
      languagesByRole: languagesByAdmin.get(a.saiId) || {},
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

async function saveRule(profile, item, toggleOnly) {
  const editing = item.id != null
  if (
    typeof item.active !== 'boolean' ||
    (editing && (!positiveId(item.id) || !Number.isSafeInteger(item.revision)))
  )
    throw problem(400, 'Choose a valid rule and status.')
  let rule
  if (!toggleOnly) {
    // Above units each designation or role is marked to fill, view or both; one without
    // marks takes the rule's. The rule fills when any of them fills and views when any views.
    const marks =
      item.scopeKind !== 'unit' && Array.isArray(item.assignments) && item.assignments.length
        ? item.assignments.map((entry) => assignmentPermission(item, entry))
        : null
    if (marks?.some((m) => !m.canFill && !m.canView))
      throw problem(400, levelPermissionMessage)
    const permission = marks
      ? { canFill: marks.some((m) => m.canFill), canView: marks.some((m) => m.canView) }
      : { canFill: item.canFill, canView: item.canView }
    if (!validRulePermission({ scopeKind: item.scopeKind, ...permission }))
      throw problem(
        400,
        item.scopeKind === 'unit'
          ? 'Samithi / Bhajan Mandali assignments require fill and submit permission.'
          : levelPermissionMessage,
      )
    if (
      !text(item.name, 160) ||
      !Object.hasOwn(scopeNames, item.scopeKind) ||
      ![0, 1, false, true].includes(item.reviewOnly) ||
      !Array.isArray(item.assignments) ||
      !item.assignments.length
    )
      throw problem(
        400,
        'Enter a name and choose assignments from the selected level.',
      )
    const catalogue = await assignmentCatalogue(
      item.scopeKind,
      Boolean(item.reviewOnly),
    )
    const selected = new Map()
    for (const [i, entry] of item.assignments.entries()) {
      const match = catalogue.find(
        (r) =>
          r.sourceType === entry?.sourceType && r.sourceId === entry?.sourceId,
      )
      if (!match)
        throw problem(
          400,
          'Choose assignments available at the selected level.',
        )
      selected.set(match.sourceType + ':' + match.sourceId, marks ? { ...match, ...marks[i] } : match)
    }
    const assignments = [...selected.values()]
    rule = {
      name: item.name.trim(),
      scopeKind: item.scopeKind,
      assignments,
      canFill: marks ? assignments.some((a) => a.canFill) : permission.canFill,
      canView: marks ? assignments.some((a) => a.canView) : permission.canView,
      reviewOnly: Number(item.reviewOnly),
      active: item.active,
    }
  } else if (!editing || item.active)
    throw problem(400, 'Choose an existing rule to deactivate.')
  return transaction(async (q) => {
    let id = item.id,
      before = null
    if (editing) {
      const [old] = await q(ruleSelect + ' WHERE id=? FOR UPDATE', [id])
      if (!old || old.revision !== item.revision)
        throw problem(409, 'This rule changed. Reload its latest settings.')
      before = decodeRule(old)
      if (toggleOnly) rule = { ...before, active: false }
      if (rule.reviewOnly !== before.reviewOnly)
        throw problem(400, 'The rule belongs to a different catalogue.')
    }
    const values = [
      rule.name,
      rule.scopeKind,
      JSON.stringify(rule.assignments),
      rule.canFill,
      rule.canView,
      rule.active,
      rule.reviewOnly,
    ]
    if (editing)
      await q(
        'UPDATE sai_permission_rule SET name=?,scope_kind=?,assignments=?,can_fill=?,can_view=?,active=?,review_only=?,revision=revision+1 WHERE id=?',
        [...values, id],
      )
    else
      id = (
        await q(
          'INSERT INTO sai_permission_rule(name,scope_kind,assignments,can_fill,can_view,active,review_only) VALUES (?,?,?,?,?,?,?)',
          values,
        )
      ).insertId
    const action = !editing
      ? 'Created'
      : Boolean(before.active) === rule.active
        ? 'Modified'
        : rule.active
          ? 'Activated'
          : 'Deactivated'
    const receipt = await q(
      `INSERT INTO audit_event(actor_id,object_type,object_id,action_code,operation_detail,details)
      SELECT id,'SAI_RULE',?,?,?,? FROM app_user WHERE external_subject=?`,
      [
        String(id),
        action,
        rule.name,
        JSON.stringify({
          before,
          after: { ...rule, id, revision: editing ? item.revision + 1 : 0 },
        }),
        profile.phone,
      ],
    )
    if (!receipt.affectedRows)
      throw problem(
        409,
        'The access rule change could not be attributed to an administrator.',
      )
    return configuration(q)
  })
}

export async function manageSaiAccess(profile, body) {
  if (!profile.rights.includes('users'))
    throw problem(403, 'Account management permission is required.')
  if (body.action === 'accessConfiguration')
    return transaction(configuration, true)
  const item = body.item || {}
  if (body.action === 'accessCatalogue') {
    if (typeof body.reviewOnly !== 'boolean')
      throw problem(400, 'Choose the assignment catalogue.')
    return {
      entries: await assignmentCatalogue(body.scopeKind, body.reviewOnly),
    }
  }
  if (
    body.action === 'saveAccessRule' ||
    body.action === 'deactivateAccessRule'
  )
    return saveRule(profile, item, body.action === 'deactivateAccessRule')
  if (!text(item.name, body.action === 'saveAccessRole' ? 120 : 160))
    throw problem(400, 'Enter a valid name.')
  const name = item.name.trim()
  try {
    return await transaction(async (q) => {
      let objectId
      if (body.action === 'saveAccessRole') {
        item.features = currentRights(item.features)
        if (
          !Array.isArray(item.features) ||
          !item.features.length ||
          item.features.some((f) => !Object.hasOwn(adminPermissions, f))
        )
          throw problem(400, 'Select at least one supported permission.')
        if (item.translationLanguages?.length)
          throw problem(400, 'Choose translation languages on the admin profile. Refresh to use the current role editor.')
        objectId = item.id
        if (objectId) {
          updated(
            await q(
              'UPDATE app_role SET portal_name=?,portal_revision=portal_revision+1 WHERE id=? AND portal_name IS NOT NULL AND portal_revision=?',
              [name, objectId, item.revision],
            ),
          )
          if (!item.features.includes('translate'))
            await q('DELETE FROM admin_role_translation_language WHERE role_id=?', [objectId])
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
        objectId = normaliseSaiId(item.saiId)
        if (!objectId)
          throw problem(400, 'Enter the Sai Connect ID using digits only.')
        if (typeof item.active !== 'boolean')
          throw problem(400, 'Choose an active or inactive profile status.')
        if (
          !Array.isArray(item.roleIds) ||
          !item.roleIds.length ||
          item.roleIds.some((id) => !positiveId(id))
        )
          throw problem(
            400,
            'Select at least one valid admin role.',
          )
        const mobile = item.mobile
        // An older profile can still be deactivated before its number is recorded.
        const allowMissing = item.revision != null && !item.active && (mobile == null || mobile === '')
        if (!allowMissing && (typeof mobile !== 'string' || !/^\d{10}$/.test(mobile)))
          throw problem(400, 'Enter a 10-digit registered mobile number.')
        if (item.revision != null) {
          updated(
            await q(
              'UPDATE sai_admin_profile SET name=?,mobile=COALESCE(?,mobile),active=?,revision=revision+1 WHERE sai_id=? AND revision=?',
              [name, mobile || null, item.active, objectId, item.revision],
            ),
          )
          await q('DELETE FROM sai_admin_role WHERE sai_id=?', [objectId])
        } else
          await q(
            'INSERT INTO sai_admin_profile(sai_id,name,mobile,active) VALUES (?,?,?,?)',
            [objectId, name, mobile, item.active],
          )
        let needsLanguages = false
        let hasLanguages = false
        for (const id of [...new Set(item.roleIds)].sort((a,b) => a-b)) {
          const result = await q(
            'INSERT INTO sai_admin_role(sai_id,role_id) SELECT ?,id FROM app_role WHERE id=? AND portal_name IS NOT NULL',
            [objectId, id],
          )
          if (!result.affectedRows)
            throw problem(400, 'Select an existing portal role.')
          const translating = await q("SELECT role_id FROM role_permission WHERE role_id=? AND permission_code='translate'", [id])
          if (!translating.length) continue
          needsLanguages = true
          const locales = item.languagesByRole?.[id] ?? []
          if (!Array.isArray(locales) ||
              locales.some((locale) => !questionLanguages.some(({id}) => id === locale)))
            throw problem(400, 'Choose supported regional languages for this profile.')
          if (locales.length) hasLanguages = true
          for (const locale of new Set(locales))
            await q('INSERT INTO admin_role_translation_language(sai_id,role_id,locale_code) VALUES (?,?,?)', [objectId,id,locale])
        }
        if (item.active && needsLanguages && !hasLanguages)
          throw problem(400, 'Choose at least one translation language for this profile.')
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
  const saiId = normaliseSaiId(d?.SaiConnectID)
  const phone = memberIdentifier(d?.RegisteredMobile)
  if (
    body?.Success !== true ||
    !d ||
    (d.MemberID != null && !positiveId(d.MemberID)) ||
    !saiId ||
    phone?.length !== 10 ||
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
        level: Number(scope.AdminLevelID),
        name: entry[idKey.replace('ID', 'Name')],
        localeName: scope.LocaleName,
        locale: String(scope.LocaleID),
        key: 'sc:' + scope.AdminLevelID + ':' + scope.LocaleID,
      })
    }
  }
  return {
    memberId: d.MemberID == null ? null : String(d.MemberID),
    saiId,
    phone,
    name: d.MemberName.trim(),
    assignments,
  }
}

// Each live choice binds one typed assignment to exactly one validated locale.
export function memberRoleChoices(member, rules) {
  const choices = new Map()
  for (const assignment of member.assignments) {
    for (const rule of rules) {
      if (!rule.active || rule.reviewOnly || !validRulePermission(rule) ||
          saiAdminLevelIds[rule.scopeKind] !== assignment.level) continue
      const entry = rule.assignments.find((a) =>
        a.sourceType === assignment.sourceType && a.sourceId === assignment.sourceId)
      if (!entry) continue
      const id = [assignment.sourceType, assignment.sourceId, assignment.key].join('/')
      const designation = assignment.name || entry.name
      const name = [designation, scopeNames[rule.scopeKind], assignment.localeName].filter(Boolean).join(' · ')
      // Above units, each designation or role is marked to view, to answer its body's own questionnaire, or both.
      const { canFill, canView } = assignmentPermission(rule, entry)
      if (rule.scopeKind === 'unit' || canView)
        choices.set(id, { id, assignment, designation, scopeKind: rule.scopeKind, name })
      if (rule.scopeKind !== 'unit' && canFill)
        choices.set(id + '/fill', { id: id + '/fill', assignment, designation, scopeKind: rule.scopeKind, fill: true,
          name: 'Fill questionnaire · ' + name })
    }
  }
  return [...choices.values()]
}

export function matchedScopes(member, rules, hierarchy, includeInactiveViewers = false) {
  const byKey = new Map(hierarchy.map((r) => [r.key, r]))
  const respondent = new Map(),
    viewer = new Map(),
    levelRespondent = new Map()
  function add(scopes, node, grants, assignment) {
    const entry = grants[0].assignments.find(a =>
      a.sourceType === assignment.sourceType && a.sourceId === assignment.sourceId)
    const designation = assignment.name || entry.name
    const names = scopes.get(node.key)?.designations || []
    scopes.set(node.key, designation
      ? { ...node, designations: [...new Set([...names, designation])] }
      : scopes.get(node.key) || node)
  }
  for (const assignment of member.assignments) {
    const node = byKey.get(assignment.key)
    if (!node || (node.active === false && (!includeInactiveViewers || node.kind === 'unit'))) continue
    const entryOf = (rule) =>
      rule.assignments.find(
        (a) =>
          a.sourceType === assignment.sourceType &&
          a.sourceId === assignment.sourceId,
      )
    const matching = rules.filter(
      (rule) =>
        rule.active &&
        rule.scopeKind === node.kind &&
        (rule.reviewOnly || node.level === saiAdminLevelIds[rule.scopeKind]) &&
        entryOf(rule),
    )
    const allows = (rule) => assignmentPermission(rule, entryOf(rule))
    const grants = matching.filter(rule => node.kind === 'unit' ? rule.canFill && !rule.canView : allows(rule).canView)
    if (grants.length) add(node.kind === 'unit' ? respondent : viewer, node, grants, assignment)
    // Above units, a designation or role marked to fill answers the body's own questionnaire,
    // whether or not it views. The body must be active.
    const fills = node.kind === 'unit' || node.active === false ? [] : matching.filter((rule) => allows(rule).canFill)
    if (fills.length) add(levelRespondent, node, fills, assignment)
  }
  return {
    respondent: [...respondent.values()],
    viewer: [...viewer.values()],
    levelRespondent: [...levelRespondent.values()],
  }
}

export async function memberAdminAccess(member) {
  const rows = await query(
    `SELECT DISTINCT p.permission_code AS feature, l.locale_code AS locale
     FROM sai_admin_profile a JOIN sai_admin_role ar ON ar.sai_id=a.sai_id
     JOIN role_permission p ON p.role_id=ar.role_id
     LEFT JOIN admin_role_translation_language l ON l.sai_id=a.sai_id AND l.role_id=p.role_id AND p.permission_code='translate'
     WHERE a.sai_id=? AND a.active=1 AND (p.permission_code<>'translate' OR l.locale_code IS NOT NULL)`,
    [member.saiId],
  )
  return {
    rights: currentRights(rows.map((r) => r.feature)).filter((f) => Object.hasOwn(adminPermissions, f)),
    translationLanguages: rows.map((r) => r.locale).filter(Boolean),
  }
}

export const accessRules = async (review) =>
  (await query(ruleSelect + ' WHERE active=1 AND review_only=?', [review])).map(
    decodeRule,
  )
