import type { EntryRow } from '@/data/types'

export const MODULE = 'signature'
export const ENTITY = '署名登记'
export const NAME = '署名登记'
export const OPERATION_TERM = "确认署名"
export const FIELDS = ["署名文字", "作者单位", "刊号", "登记编号", "负责人", "生效版本", "附注"]
export const REQUIRED_FIELDS = ["署名文字", "作者单位", "刊号"]
export const STATUS_ORDER = ["拟稿", "待审读", "已核准", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认署名": "已核准", "送交审读": "待审读", "申请撤回": "已撤回"}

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
