import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea'
import { Menu } from '@mantine/core'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUp, Square, Slash } from 'lucide-react'

interface AssistantComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  disabled?: boolean
  sending?: boolean
  running?: boolean
}

export default function AssistantComposer({
  value,
  onChange,
  onSend,
  onStop,
  disabled = false,
  sending = false,
  running = false,
}: AssistantComposerProps) {
  const input = useRef<HTMLTextAreaElement>(null)
  const { t } = useTranslation()
  const placeholder = t('assistant.placeholder')
  const action = t(running ? 'common.stop' : 'common.send')
  const canSend = value.trim().length > 0 && !disabled && !sending && !running
  const triggerDisabled = disabled || sending || running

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
    </div>
  )
}
