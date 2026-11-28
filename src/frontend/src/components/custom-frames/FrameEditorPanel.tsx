import {
  ActionIcon,
  Badge,
  Button,
  Group,
  NumberInput,
  Paper,
  SimpleGrid,
  Slider,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core'
import { Play, Plus, Save, Trash2 } from 'lucide-react'
import type { ParameterSpec } from '@/api/customFrames'

interface FrameEditorPanelProps {
  metricId: string
  name: string
  description: string
  forkedFrom: string | null
  sourceCode: string
  parameters: ParameterSpec[]
  paramValues: Record<string, number>
  includeSensitivity: boolean
  canWrite: boolean
  previewLoading: boolean
  saving: boolean
  onMetricIdChange: (value: string) => void
  onNameChange: (value: string) => void
  onDescriptionChange: (value: string) => void
  onSourceCodeChange: (value: string) => void
  onParametersChange: (params: ParameterSpec[]) => void
  onParamValueChange: (name: string, value: number) => void
  onIncludeSensitivityChange: (checked: boolean) => void
  onPreview: () => void
  onSaveVersion: () => void
}

export function FrameEditorPanel({
  metricId,
  name,
  description,
  forkedFrom,
  sourceCode,
  parameters,
  paramValues,
  includeSensitivity,
  canWrite,
  previewLoading,
  saving,
  onMetricIdChange,
  onNameChange,
  onDescriptionChange,
  onSourceCodeChange,
  onParametersChange,
  onParamValueChange,
  onIncludeSensitivityChange,
  onPreview,
  onSaveVersion,
}: FrameEditorPanelProps) {
  function handleAddParameter() {
    const idx = parameters.length + 1
    const nextName = `param_${idx}`
    const nextSpec: ParameterSpec = {
      name: nextName,
      label: `Parameter ${idx}`,
      default: 1.0,
      min: 0.0,
      max: 2.0,
      step: 0.1,
      unit: 'x',
    }
    onParametersChange([...parameters, nextSpec])
    onParamValueChange(nextName, nextSpec.default)
  }

  function handleUpdateSpec(index: number, patch: Partial<ParameterSpec>) {
    const next = parameters.map((spec, idx) => (idx === index ? { ...spec, ...patch } : spec))
    onParametersChange(next)
  }

  function handleRemoveParameter(index: number) {
    onParametersChange(parameters.filter((_, idx) => idx !== index))
  }

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <Text fw={600}>Frame Definition</Text>
            {forkedFrom && <Badge size="xs" variant="light" color="violet">forked from {forkedFrom}</Badge>}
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
              Run Tier-1 Preview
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

        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="sm">
          <TextInput
            label="Metric Name"
            value={name}
            onChange={(e) => onNameChange(e.currentTarget.value)}
            placeholder="Custom Stimulus INOL"
            size="xs"
          />
          <TextInput
            label="Metric ID (slug)"
            value={metricId}
            onChange={(e) => onMetricIdChange(e.currentTarget.value)}
            placeholder="custom_inol"
            size="xs"
          />
          <TextInput
            label="Description"
            value={description}
            onChange={(e) => onDescriptionChange(e.currentTarget.value)}
            placeholder="What signal this formula captures"
            size="xs"
          />
        </SimpleGrid>

        <Stack gap="xs">
          <Group justify="space-between">
            <Text fw={500} fz="sm">Bounded Parameters</Text>
            <Button size="compact-xs" variant="subtle" leftSection={<Plus size={12} />} onClick={handleAddParameter}>
              Add parameter
            </Button>
          </Group>
          {parameters.length === 0 ? (
            <Text fz="xs" c="dimmed">No bounded parameters declared.</Text>
          ) : (
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
              {parameters.map((spec, idx) => {
                const currentValue = paramValues[spec.name] ?? spec.default
                return (
                  <Paper key={`${spec.name}-${idx}`} withBorder p="xs" radius="sm">
                    <Stack gap={6}>
                      <Group justify="space-between" wrap="nowrap">
                        <Group gap={6} wrap="nowrap">
                          <Text fw={500} fz="xs">{spec.label}</Text>
                          <Badge size="xs" variant="light" color="blue">
                            {currentValue.toFixed(2)} {spec.unit}
                          </Badge>
                        </Group>
                        <Group gap={4} wrap="nowrap">
                          <Text fz={11} c="dimmed">[{spec.min}, {spec.max}]</Text>
                          <ActionIcon
                            size="xs"
                            variant="subtle"
                            color="red"
                            aria-label={`Remove ${spec.name}`}
                            onClick={() => handleRemoveParameter(idx)}
                          >
                            <Trash2 size={12} />
                          </ActionIcon>
                        </Group>
                      </Group>
                      <Slider
                        size="sm"
                        min={spec.min}
                        max={spec.max}
                        step={spec.step}
                        value={currentValue}
                        onChange={(val) => onParamValueChange(spec.name, val)}
                      />
                      <SimpleGrid cols={4} spacing={4}>
                        <TextInput
                          size="xs"
                          label="Key"
                          value={spec.name}
                          onChange={(e) => handleUpdateSpec(idx, { name: e.currentTarget.value })}
                        />
                        <NumberInput
                          size="xs"
                          label="Min"
                          value={spec.min}
                          step={spec.step}
                          onChange={(v) => typeof v === 'number' && handleUpdateSpec(idx, { min: v })}
                        />
                        <NumberInput
                          size="xs"
                          label="Max"
                          value={spec.max}
                          step={spec.step}
                          onChange={(v) => typeof v === 'number' && handleUpdateSpec(idx, { max: v })}
                        />
                        <TextInput
                          size="xs"
                          label="Unit"
                          value={spec.unit}
                          onChange={(e) => handleUpdateSpec(idx, { unit: e.currentTarget.value })}
                        />
                      </SimpleGrid>
                    </Stack>
                  </Paper>
                )
              })}
            </SimpleGrid>
          )}
        </Stack>

        <Textarea
          label="Python Frame Entrypoint — def compute(frames, params) -> dict"
          value={sourceCode}
          onChange={(e) => onSourceCodeChange(e.currentTarget.value)}
          minRows={12}
          maxRows={22}
          autosize
          styles={{
            input: {
              fontFamily: 'var(--font-mono, monospace)',
              fontSize: 12,
              lineHeight: 1.5,
            },
          }}
        />
      </Stack>
    </Paper>
  )
}
