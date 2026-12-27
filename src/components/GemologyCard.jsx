import { GEMOLOGY_BASICS, getGemologyTheory } from '../data/gemologyTheory.js'
import { readLanguage, t as tr } from '../lib/i18n.js'

export default function GemologyCard({ entry }) {
  const theory = getGemologyTheory(entry)
  return (
    <section className="mx-5 mt-5 rounded-md border border-sky-400/25 bg-sky-950/20 p-4 text-sm text-stone-300" aria-label={tr('宝石学科学说明')}>
      <h3 className="mb-2 font-serif text-base text-sky-200">{tr('宝石各论 · 科学小卡')}</h3>
      <p className="leading-relaxed">{readLanguage() === 'en' && theory.text_en ? theory.text_en : tr(theory.text)}</p>
      {theory.pages && <p className="mt-2 text-xs text-stone-500">{tr('参考：《系统宝石学》，PDF 第 {0} 页。这里说明材料类别，不等于对图中标本、产地或处理状态的鉴定。', [theory.pages])}</p>}
      {theory.source_url && <p className="mt-2 text-xs text-stone-500">{tr('本书各论未单列此材料；补充来源：')}<a href={theory.source_url} target="_blank" rel="noreferrer" className="text-sky-300 hover:text-sky-100">{readLanguage() === 'en' ? 'Research source ↗' : `${theory.source_title} ↗`}</a>{tr('。这里说明材料类别，不等于对图中标本、产地或处理状态的鉴定。')}</p>}
      <details className="mt-3 border-t border-ink-700 pt-3">
        <summary className="cursor-pointer text-xs text-sky-200">{tr('宝石学的三个基础概念')}</summary>
        <ul className="mt-3 space-y-2 text-xs leading-relaxed">
          {GEMOLOGY_BASICS.map(({ title, text, pages }) => (
            <li key={title}><strong className="text-stone-200">{tr(title)}：</strong>{tr(text)}<span className="text-stone-500">{tr('（PDF 第 {0} 页）', [pages])}</span></li>
          ))}
        </ul>
      </details>
    </section>
  )
}
