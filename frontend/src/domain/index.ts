import * as article from './article'
import * as pagelayout from './pagelayout'
import * as paraindex from './paraindex'
import * as revlog from './revlog'
import * as proofread from './proofread'
import * as signature from './signature'
import * as figurenote from './figurenote'
import * as publishver from './publishver'
import * as stylenorm from './stylenorm'
import * as citeauth from './citeauth'
import * as taskassign from './taskassign'
import * as erratum from './erratum'
import * as filing from './filing'
import * as columnplan from './columnplan'
import * as precheck from './precheck'
import * as pubchecklist from './pubchecklist'
import * as debugfile from './debugfile'
import * as shiftlog from './shiftlog'

const DOMAINS = {
  article,
  pagelayout,
  paraindex,
  revlog,
  proofread,
  signature,
  figurenote,
  publishver,
  stylenorm,
  citeauth,
  taskassign,
  erratum,
  filing,
  columnplan,
  precheck,
  pubchecklist,
  debugfile,
  shiftlog,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}
