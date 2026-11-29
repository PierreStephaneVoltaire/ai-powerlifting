import {
  ActionIcon,
  Badge,
  Button,
  Divider,
  Group,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Slider,
  Stack,
  Switch,
  Text,
  TextInput,
} from '@mantine/core'
import { Play, Plus, Save, Trash2 } from 'lucide-react'
import type {
  FormulaTerm,
  FrameAggregationKind,
  FrameDataSource,
  FrameFormulaKind,
  FrameGroupBy,
  FrameLiftFilter,
  FrameNormalizeKind,
  FrameSpec,
  FrameTransformKind,
  ParameterSpec,
  ZoneRule,
} from '@/api/customFrames'
import {
  AGG_LABELS,
  FORMULA_KIND_LABELS,
  GROUP_LABELS,
  LIFT_LABELS,
  NORM_LABELS,
  SOURCE_LABELS,
  TRANSFORM_LABELS,
} from './labels'

const SOURCE_OPTIONS: Array<{ value: FrameDataSource; label: string }> = [
  { value: 'weekly_loads', label: SOURCE_LABELS.weekly_loads },
  { value: 'sets', label: SOURCE_LABELS.sets },
  { value: 'sessions', label: SOURCE_LABELS.sessions },
  { value: 'competitions', label: SOURCE_LABELS.competitions },
]

const KIND_OPTIONS: Array<{ value: FrameFormulaKind; label: string }> = [
  { value: 'weighted_sum', label: FORMULA_KIND_LABELS.weighted_sum },
  { value: 'inol', label: FORMULA_KIND_LABELS.inol },
  { value: 'rolling_regression', label: FORMULA_KIND_LABELS.rolling_regression },
  { value: 'recovery_decay', label: FORMULA_KIND_LABELS.recovery_decay },
  { value: 'ratio', label: FORMULA_KIND_LABELS.ratio },
]

const GROUP_OPTIONS: Array<{ value: FrameGroupBy; label: string }> = [
  { value: 'week', label: GROUP_LABELS.week },
  { value: 'session', label: GROUP_LABELS.session },
  { value: 'date', label: GROUP_LABELS.date },
]

const LIFT_OPTIONS: Array<{ value: FrameLiftFilter; label: string }> = [
  { value: 'all', label: LIFT_LABELS.all },
  { value: 'squat', label: LIFT_LABELS.squat },
  { value: 'bench', label: LIFT_LABELS.bench },
  { value: 'deadlift', label: LIFT_LABELS.deadlift },
]

const AGG_OPTIONS: Array<{ value: FrameAggregationKind; label: string }> = [
  { value: 'mean', label: AGG_LABELS.mean },
  { value: 'sum', label: AGG_LABELS.sum },
  { value: 'max', label: AGG_LABELS.max },
  { value: 'min', label: AGG_LABELS.min },
  { value: 'last', label: AGG_LABELS.last },
  { value: 'count', label: AGG_LABELS.count },
]

const NORM_OPTIONS: Array<{ value: FrameNormalizeKind; label: string }> = [
  { value: 'none', label: NORM_LABELS.none },
  { value: 'zscore', label: NORM_LABELS.zscore },
  { value: 'pct_max', label: NORM_LABELS.pct_max },
]

const TRANSFORM_OPTIONS: Array<{ value: FrameTransformKind; label: string }> = [
  { value: 'none', label: TRANSFORM_LABELS.none },
  { value: 'rolling_mean', label: TRANSFORM_LABELS.rolling_mean },
  { value: 'ewma', label: TRANSFORM_LABELS.ewma },
  { value: 'rolling_slope', label: TRANSFORM_LABELS.rolling_slope },
  { value: 'exponential_decay', label: TRANSFORM_LABELS.exponential_decay },
]

const FIELDS_BY_SOURCE: Record<FrameDataSource, Array<{ value: string; label: string }>> = {
  sets: [
    { value: 'e1rm_kg', label: 'Estimated 1RM (kg)' },
    { value: 'kg', label: 'Load (kg)' },
    { value: 'reps', label: 'Reps' },
    { value: 'rpe', label: 'RPE' },
    { value: 'volume_kg', label: 'Set Volume (kg)' },
    { value: 'intensity_pct', label: 'Relative Intensity (%)' },
    { value: 'set_count', label: 'Working Set Count' },
  ],
  sessions: [
    { value: 'session_rpe', label: 'Session RPE' },
    { value: 'body_weight_kg', label: 'Bodyweight (kg)' },
    { value: 'wellness_mean', label: 'Wellness Average' },
    { value: 'completed_flag', label: 'Completion Rate' },
  ],
  weekly_loads: [
    { value: 'axial', label: 'Axial Fatigue' },
    { value: 'neural', label: 'Neural Fatigue' },
    { value: 'peripheral', label: 'Peripheral Fatigue' },
    { value: 'systemic', label: 'Systemic Fatigue' },
    { value: 'fi_score', label: 'Fatigue Index' },
    { value: 'tsb', label: 'Training Stress Balance (TSB)' },
    { value: 'acwr', label: 'Workload Ratio (ACWR)' },
    { value: 'raw_inol_squat', label: 'Raw Squat INOL' },
    { value: 'raw_inol_bench', label: 'Raw Bench INOL' },
    { value: 'raw_inol_deadlift', label: 'Raw Deadlift INOL' },
    { value: 'wellness_mean', label: 'Wellness Average' },
    { value: 'e1rm_total_kg', label: 'Estimated Total (kg)' },
  ],
  competitions: [
    { value: 'total_kg', label: 'Meet Total (kg)' },
    { value: 'dots', label: 'DOTS Score' },
    { value: 'squat_kg', label: 'Meet Squat (kg)' },
    { value: 'bench_kg', label: 'Meet Bench (kg)' },
    { value: 'deadlift_kg', label: 'Meet Deadlift (kg)' },
    { value: 'bw_kg', label: 'Weigh-In Bodyweight (kg)' },
  ],
}

interface FrameEditorPanelProps {
  name: string
  description: string
  starterLabel: string | null
  spec: FrameSpec
  parameters: ParameterSpec[]
  paramValues: Record<string, number>
  includeSensitivity: boolean
  canWrite: boolean
  previewLoading: boolean
  saving: boolean
  onNameChange: (value: string) => void
  onDescriptionChange: (value: string) => void
  onSpecChange: (spec: FrameSpec) => void
  onParametersChange: (params: ParameterSpec[]) => void
  onParamValueChange: (name: string, value: number) => void
  onIncludeSensitivityChange: (checked: boolean) => void
  onPreview: () => void
  onSaveVersion: () => void
}

export function FrameEditorPanel({
  name,
  description,
  starterLabel,
  spec,
  parameters,
  paramValues,
  includeSensitivity,
  canWrite,
  previewLoading,
  saving,
  onNameChange,
  onDescriptionChange,
  onSpecChange,
  onParametersChange,
  onParamValueChange,
  onIncludeSensitivityChange,
  onPreview,
  onSaveVersion,
}: FrameEditorPanelProps) {
  const fieldOptions = FIELDS_BY_SOURCE[spec.source] ?? FIELDS_BY_SOURCE.weekly_loads
  const paramSelectOptions = [
    { value: '', label: 'Fixed value' },
    ...parameters.map(p => ({ value: p.name, label: `Slider: ${p.label}` })),
  ]

  function handleSourceChange(nextSource: FrameDataSource) {
    const allowed = new Set(FIELDS_BY_SOURCE[nextSource].map(f => f.value))
    const fallback = FIELDS_BY_SOURCE[nextSource][0]
    const nextTerms = spec.terms.map(t => (
      allowed.has(t.field) ? t : { ...t, field: fallback.value, label: fallback.label }
    ))
    onSpecChange({ ...spec, source: nextSource, terms: nextTerms })
  }

  function handleAddTerm() {
    const defaultField = fieldOptions[0]
    const nextTerm: FormulaTerm = {
      label: defaultField.label,
      field: defaultField.value,
      agg: 'mean',
      weight: 1.0,
      weight_param: null,
      scale: 1.0,
      offset: 0.0,
      normalize: 'none',
    }
    onSpecChange({ ...spec, terms: [...spec.terms, nextTerm] })
  }

  function handleUpdateTerm(index: number, patch: Partial<FormulaTerm>) {
    const next = spec.terms.map((term, idx) => (idx === index ? { ...term, ...patch } : term))
    onSpecChange({ ...spec, terms: next })
  }

  function handleRemoveTerm(index: number) {
    onSpecChange({ ...spec, terms: spec.terms.filter((_, idx) => idx !== index) })
  }

  function handleAddZone() {
    const nextZone: ZoneRule = { label: `Zone ${spec.zones.length + 1}`, max: null, max_param: null }
    onSpecChange({ ...spec, zones: [...spec.zones, nextZone] })
  }

  function handleUpdateZone(index: number, patch: Partial<ZoneRule>) {
    const next = spec.zones.map((z, idx) => (idx === index ? { ...z, ...patch } : z))
    onSpecChange({ ...spec, zones: next })
  }

  function handleRemoveZone(index: number) {
    onSpecChange({ ...spec, zones: spec.zones.filter((_, idx) => idx !== index) })
  }

  function handleAddParameter() {
    const idx = parameters.length + 1
    const nextName = `weight_${idx}`
    const nextSpec: ParameterSpec = {
      name: nextName,
      label: `Slider ${idx}`,
      default: 1.0,
      min: 0.0,
      max: 2.0,
      step: 0.1,
      unit: 'x',
    }
    onParametersChange([...parameters, nextSpec])
    onParamValueChange(nextName, nextSpec.default)
  }

  function handleUpdateParam(index: number, patch: Partial<ParameterSpec>) {
    const next = parameters.map((p, idx) => (idx === index ? { ...p, ...patch } : p))
    onParametersChange(next)
  }

  function handleRemoveParameter(index: number) {
    const removed = parameters[index]?.name
    onParametersChange(parameters.filter((_, idx) => idx !== index))
    if (removed) {
      onSpecChange({
        ...spec,
        terms: spec.terms.map(t => (t.weight_param === removed ? { ...t, weight_param: null } : t)),
        zones: spec.zones.map(z => (z.max_param === removed ? { ...z, max_param: null } : z)),
      })
    }
  }

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <Text fw={600}>Formula Builder</Text>
            {starterLabel && <Badge size="xs" variant="light" color="violet">Based on {starterLabel}</Badge>}
          </Group>
          <Group gap="xs">
            <Switch
              size="xs"
              label="±10% sensitivity band"
              checked={includeSensitivity}
              onChange={(event) => onIncludeSensitivityChange(event.currentTarget.checked)}
            />
            <Button
              size="xs"
              variant="light"
              color="blue"
              leftSection={<Play size={14} />}
              loading={previewLoading}
              onClick={onPreview}
            >
              Preview Metric
            </Button>
            <Button
              size="xs"
              color="teal"
              leftSection={<Save size={14} />}
              loading={saving}
              disabled={!canWrite}
              onClick={onSaveVersion}
            >
              Save New Version
            </Button>
          </Group>
        </Group>

        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
          <TextInput
            label="Metric Name"
            value={name}
            onChange={(e) => onNameChange(e.currentTarget.value)}
            placeholder="Custom Meet Readiness"
            size="xs"
          />
          <TextInput
            label="Notes / Purpose"
            value={description}
            onChange={(e) => onDescriptionChange(e.currentTarget.value)}
            placeholder="What signal this formula tracks"
            size="xs"
          />
        </SimpleGrid>

        <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="sm">
          <Select
            size="xs"
            label="Formula Type"
            data={KIND_OPTIONS}
            value={spec.kind}
            onChange={(val) => val && onSpecChange({ ...spec, kind: val as FrameFormulaKind })}
          />
          <Select
            size="xs"
            label="Training Data"
            data={SOURCE_OPTIONS}
            value={spec.source}
            onChange={(val) => val && handleSourceChange(val as FrameDataSource)}
          />
          <Select
            size="xs"
            label="Time Grouping"
            data={GROUP_OPTIONS}
            value={spec.group_by}
            onChange={(val) => val && onSpecChange({ ...spec, group_by: val as FrameGroupBy })}
          />
          <Select
            size="xs"
            label="Lift Filter"
            data={LIFT_OPTIONS}
            value={spec.lift_filter}
            disabled={spec.source !== 'sets'}
            onChange={(val) => val && onSpecChange({ ...spec, lift_filter: val as FrameLiftFilter })}
          />
        </SimpleGrid>

        {spec.kind !== 'inol' && (
          <Stack gap="xs">
            <Group justify="space-between">
              <Text fw={500} fz="sm">
                {spec.kind === 'ratio' ? 'Ratio Inputs (Top / Bottom)' : 'Formula Inputs & Weights'}
              </Text>
              <Button size="compact-xs" variant="subtle" leftSection={<Plus size={12} />} onClick={handleAddTerm}>
                Add input
              </Button>
            </Group>
            {spec.terms.map((term, idx) => (
              <Paper key={`${term.field}-${idx}`} withBorder p="xs" radius="sm">
                <SimpleGrid cols={{ base: 1, sm: 2, md: 5 }} spacing="xs">
                  <Select
                    size="xs"
                    label="Metric Field"
                    data={fieldOptions}
                    value={term.field}
                    onChange={(val) => {
                      if (!val) return
                      const label = fieldOptions.find(f => f.value === val)?.label ?? val
                      handleUpdateTerm(idx, { field: val, label })
                    }}
                  />
                  <Select
                    size="xs"
                    label="Summary"
                    data={AGG_OPTIONS}
                    value={term.agg}
                    onChange={(val) => val && handleUpdateTerm(idx, { agg: val as FrameAggregationKind })}
                  />
                  <Select
                    size="xs"
                    label="Weight Source"
                    data={paramSelectOptions}
                    value={term.weight_param ?? ''}
                    onChange={(val) => handleUpdateTerm(idx, { weight_param: val || null })}
                  />
                  <NumberInput
                    size="xs"
                    label="Fixed Weight"
                    value={term.weight}
                    step={0.05}
                    disabled={Boolean(term.weight_param)}
                    onChange={(val) => typeof val === 'number' && handleUpdateTerm(idx, { weight: val })}
                  />
                  <Group align="flex-end" justify="space-between" wrap="nowrap">
                    <Select
                      size="xs"
                      label="Scale"
                      data={NORM_OPTIONS}
                      value={term.normalize}
                      style={{ flex: 1 }}
                      onChange={(val) => val && handleUpdateTerm(idx, { normalize: val as FrameNormalizeKind })}
                    />
                    <ActionIcon
                      size="sm"
                      variant="subtle"
                      color="red"
                      aria-label={`Remove input ${term.label}`}
                      onClick={() => handleRemoveTerm(idx)}
                    >
                      <Trash2 size={14} />
                    </ActionIcon>
                  </Group>
                </SimpleGrid>
              </Paper>
            ))}
          </Stack>
        )}

        <Divider />

        <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="sm">
          <Select
            size="xs"
            label="Trend / Smoothing"
            data={TRANSFORM_OPTIONS}
            value={spec.transform.kind}
            onChange={(val) => val && onSpecChange({ ...spec, transform: { ...spec.transform, kind: val as FrameTransformKind } })}
          />
          <NumberInput
            size="xs"
            label="Baseline Offset"
            value={spec.base_offset}
            step={1}
            onChange={(val) => typeof val === 'number' && onSpecChange({ ...spec, base_offset: val })}
          />
          <NumberInput
            size="xs"
            label="Floor (optional)"
            value={spec.transform.clamp_min ?? ''}
            onChange={(val) => onSpecChange({ ...spec, transform: { ...spec.transform, clamp_min: typeof val === 'number' ? val : null } })}
          />
          <NumberInput
            size="xs"
            label="Cap (optional)"
            value={spec.transform.clamp_max ?? ''}
            onChange={(val) => onSpecChange({ ...spec, transform: { ...spec.transform, clamp_max: typeof val === 'number' ? val : null } })}
          />
        </SimpleGrid>

        <Stack gap="xs">
          <Group justify="space-between">
            <Text fw={500} fz="sm">Tuning Sliders</Text>
            <Button size="compact-xs" variant="subtle" leftSection={<Plus size={12} />} onClick={handleAddParameter}>
              Add slider
            </Button>
          </Group>
          {parameters.length === 0 ? (
            <Text fz="xs" c="dimmed">No tuning sliders yet.</Text>
          ) : (
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
              {parameters.map((param, idx) => {
                const currentValue = paramValues[param.name] ?? param.default
                return (
                  <Paper key={`${param.name}-${idx}`} withBorder p="xs" radius="sm">
                    <Stack gap={6}>
                      <Group justify="space-between" wrap="nowrap">
                        <Group gap={6} wrap="nowrap">
                          <Text fw={500} fz="xs">{param.label}</Text>
                          <Badge size="xs" variant="light" color="blue">
                            {currentValue.toFixed(2)} {param.unit}
                          </Badge>
                        </Group>
                        <Group gap={4} wrap="nowrap">
                          <Text fz={11} c="dimmed">{param.min} – {param.max}</Text>
                          <ActionIcon
                            size="xs"
                            variant="subtle"
                            color="red"
                            aria-label={`Remove ${param.label}`}
                            onClick={() => handleRemoveParameter(idx)}
                          >
                            <Trash2 size={12} />
                          </ActionIcon>
                        </Group>
                      </Group>
                      <Slider
                        size="sm"
                        min={param.min}
                        max={param.max}
                        step={param.step}
                        value={currentValue}
                        onChange={(val) => onParamValueChange(param.name, val)}
                      />
                      <SimpleGrid cols={4} spacing={4}>
                        <TextInput
                          size="xs"
                          label="Label"
                          value={param.label}
                          onChange={(e) => handleUpdateParam(idx, { label: e.currentTarget.value })}
                        />
                        <NumberInput
                          size="xs"
                          label="Min"
                          value={param.min}
                          step={param.step}
                          onChange={(v) => typeof v === 'number' && handleUpdateParam(idx, { min: v })}
                        />
                        <NumberInput
                          size="xs"
                          label="Max"
                          value={param.max}
                          step={param.step}
                          onChange={(v) => typeof v === 'number' && handleUpdateParam(idx, { max: v })}
                        />
                        <TextInput
                          size="xs"
                          label="Unit"
                          value={param.unit}
                          onChange={(e) => handleUpdateParam(idx, { unit: e.currentTarget.value })}
                        />
                      </SimpleGrid>
                    </Stack>
                  </Paper>
                )
              })}
            </SimpleGrid>
          )}
        </Stack>

        <Stack gap="xs">
          <Group justify="space-between">
            <Text fw={500} fz="sm">Status Zones</Text>
            <Button size="compact-xs" variant="subtle" leftSection={<Plus size={12} />} onClick={handleAddZone}>
              Add zone
            </Button>
          </Group>
          <SimpleGrid cols={{ base: 1, md: 3 }} spacing="xs">
            {spec.zones.map((zone, idx) => (
              <Paper key={`${zone.label}-${idx}`} withBorder p="xs" radius="sm">
                <Group justify="space-between" mb={4}>
                  <TextInput
                    size="xs"
                    label="Zone Label"
                    value={zone.label}
                    style={{ flex: 1 }}
                    onChange={(e) => handleUpdateZone(idx, { label: e.currentTarget.value })}
                  />
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="red"
                    aria-label={`Remove zone ${zone.label}`}
                    onClick={() => handleRemoveZone(idx)}
                  >
                    <Trash2 size={12} />
                  </ActionIcon>
                </Group>
                <NumberInput
                  size="xs"
                  label="Upper Cutoff (blank = highest)"
                  value={zone.max ?? ''}
                  disabled={Boolean(zone.max_param)}
                  onChange={(val) => handleUpdateZone(idx, { max: typeof val === 'number' ? val : null })}
                />
              </Paper>
            ))}
          </SimpleGrid>
        </Stack>
      </Stack>
    </Paper>
  )
}
