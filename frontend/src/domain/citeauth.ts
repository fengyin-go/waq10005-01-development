import type { EntryRow } from '@/data/types'

export const MODULE = 'citeauth'
export const ENTITY = '摘录授权'
export const NAME = '摘录授权'
export const OPERATION_TERM = "核定授权"
export const FIELDS = ["引文出处", "授权期限", "刊号", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["引文出处", "授权期限", "刊号"]
export const STATUS_ORDER = ["拟稿", "待审读", "已核准", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"核定授权": "已核准", "送交审读": "待审读", "申请撤回": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
