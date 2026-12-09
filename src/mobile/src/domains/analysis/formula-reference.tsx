import { FORMULA_FAMILIES, formulasByFamily } from '@/domains/about/formula-data'
import { t } from '@/i18n/strings'
import { Card, CardTitle, Muted } from './ui'

const order = [
  'estimated_1rm', 'progression_rate', 'competition_projection', 'projection_calibration', 'volume_landmarks',
  'attempt_selection', 'fatigue_model', 'fatigue_index', 'inol', 'acwr', 'banister_ffm', 'monotony_strain',
  'decoupling', 'taper_quality', 'ri_distribution', 'specificity_ratio', 'readiness_score', 'dots_score',
  'ipf_gl_score', 'rpe_drift', 'compliance',
]
const formulas = FORMULA_FAMILIES.flatMap(family => formulasByFamily(family.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))

export function FormulaReference() {
  return <>
    {formulas.map(formula => <Card key={formula.id} testID={`analysis-formula-${formula.id}`}>
      <CardTitle>{formula.title}</CardTitle>
      <Muted>{formula.summary}</Muted>
      <Muted>{formula.formula}</Muted>
      {formula.variables.length ? <Muted>{t('about.variables')}</Muted> : null}
      {formula.variables.map(variable => <Muted key={variable.name}>{variable.name}: {variable.description}</Muted>)}
      {formula.thresholds?.length ? <Muted>{t('about.thresholds')}</Muted> : null}
      {formula.thresholds?.map(threshold => <Muted key={threshold.label}>{threshold.label}: {threshold.value}{threshold.flag ? ` · ${threshold.flag}` : ''}</Muted>)}
    </Card>)}
  </>
}
