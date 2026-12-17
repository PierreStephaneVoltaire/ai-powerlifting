import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea'
import { Menu } from '@mantine/core'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUp, Brain, Cpu, Square, Slash } from 'lucide-react'
import {
  type AssistantModelOverride,
  type AssistantThinkingLevel,
} from '@/api/assistant'

interface AssistantComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  disabled?: boolean
  sending?: boolean
  running?: boolean
  model?: AssistantModelOverride
  thinking?: AssistantThinkingLevel
  onModelChange?: (model: AssistantModelOverride) => void
  onThinkingChange?: (thinking: AssistantThinkingLevel) => void
}

const MODEL_OPTIONS: { value: AssistantModelOverride; labelKey: string }[] = [
  { value: '', labelKey: 'assistant.modelAuto' },
  { value: 'pl-light', labelKey: 'assistant.modelLight' },
  { value: 'pl-standard', labelKey: 'assistant.modelMedium' },
  { value: 'pl-strong', labelKey: 'assistant.modelStrong' },
]

const THINKING_OPTIONS: { value: AssistantThinkingLevel; labelKey: string }[] = [
  { value: '', labelKey: 'assistant.thinkingAuto' },
  { value: 'none', labelKey: 'assistant.thinkingNone' },
  { value: 'low', labelKey: 'assistant.thinkingLow' },
  { value: 'medium', labelKey: 'assistant.thinkingMedium' },
  { value: 'high', labelKey: 'assistant.thinkingHigh' },
]

export default function AssistantComposer({
  value,
  onChange,
  onSend,
  onStop,
  disabled = false,
  sending = false,
  running = false,
  model = '',
  thinking = '',
  onModelChange,
  onThinkingChange,
}: AssistantComposerProps) {
  const input = useRef<HTMLTextAreaElement>(null)
  const { t } = useTranslation()
  const placeholder = t('assistant.placeholder')
  const action = t(running ? 'common.stop' : 'common.send')
  const canSend = value.trim().length > 0 && !disabled && !sending && !running
  const triggerDisabled = disabled || sending || running

  const modelOption = MODEL_OPTIONS.find(option => option.value === model) ?? MODEL_OPTIONS[0]
  const thinkingOption = THINKING_OPTIONS.find(option => option.value === thinking) ?? THINKING_OPTIONS[0]
  const modelDisplay = `${t('assistant.modelLabel')}: ${t(modelOption.labelKey)}`
  const thinkingDisplay = `${t('assistant.thinkingLabel')}: ${t(thinkingOption.labelKey)}`

  return (
    <div className="assistant-composer">
      <div className="assistant-composer-controls">
        <Menu position="top-start" returnFocus={false}>
          <Menu.Target>
            <Button aria-label={t('assistant.commands')} title={t('assistant.commands')} uniform
              variant="ghost" color="secondary" disabled={triggerDisabled}>
              <Slash size={16} aria-hidden="true" />
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {(['compact', 'clear'] as const).map(command =>
              <Menu.Item key={command} onClick={() => { onChange(`/${command}`); input.current?.focus() }} disabled={triggerDisabled}>
                <strong>/{command}</strong> · {t(`assistant.${command}`)}
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
        <Textarea
          ref={input}
          aria-label={placeholder}
          autoResize
          rows={1}
          size="lg"
          variant="soft"
          maxLength={8000}
          maxRows={6}
          placeholder={placeholder}
          value={value}
          disabled={disabled}
          readOnly={sending}
          onChange={(event) => onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
              event.preventDefault()
              if (canSend) onSend()
            }
          }}
        />
        <Button
          aria-label={action}
          title={action}
          color={running ? 'secondary' : 'primary'}
          disabled={!running && !canSend}
          loading={sending}
          onClick={running ? onStop : onSend}
          uniform
        >
          {running ? <Square size={16} aria-hidden="true" /> : <ArrowUp size={18} aria-hidden="true" />}
        </Button>
      </div>
      <div className="assistant-composer-overrides">
        <Menu position="top-start" returnFocus={false}>
          <Menu.Target>
            <Button
              data-testid="assistant-model-select"
              aria-label={t('assistant.modelLabel')}
              title={t('assistant.modelLabel')}
              variant="ghost"
              color="secondary"
              size="sm"
              className="assistant-pill"
              disabled={triggerDisabled}
            >
              <Cpu size={13} aria-hidden="true" />
              <span>{modelDisplay}</span>
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {MODEL_OPTIONS.map(option => (
              <Menu.Item
                key={option.value}
                disabled={triggerDisabled}
                onClick={() => {
                  onModelChange?.(option.value)
                  input.current?.focus()
                }}
              >
                {option.value === '' ? t(option.labelKey) : `${t(option.labelKey)} (${option.value})`}
                {model === option.value && <span style={{ marginLeft: 'auto', paddingLeft: 8 }}>✓</span>}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
        <Menu position="top-start" returnFocus={false}>
          <Menu.Target>
            <Button
              data-testid="assistant-thinking-select"
              aria-label={t('assistant.thinkingLabel')}
              title={t('assistant.thinkingLabel')}
              variant="ghost"
              color="secondary"
              size="sm"
              className="assistant-pill"
              disabled={triggerDisabled}
            >
              <Brain size={13} aria-hidden="true" />
              <span>{thinkingDisplay}</span>
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {THINKING_OPTIONS.map(option => (
              <Menu.Item
                key={option.value}
                disabled={triggerDisabled}
                onClick={() => {
                  onThinkingChange?.(option.value)
                  input.current?.focus()
                }}
              >
                {t(option.labelKey)}
                {thinking === option.value && <span style={{ marginLeft: 'auto', paddingLeft: 8 }}>✓</span>}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      </div>
    </div>
  )
}
