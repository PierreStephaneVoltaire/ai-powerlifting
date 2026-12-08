import { Markdown } from '@openai/apps-sdk-ui/components/Markdown'

export default function AssistantReply({ text }: { text: string }) {
  return <Markdown className="assistant-reply" breakNewLines skipHtml disallowedElements={['img', 'input']}>{text}</Markdown>
}
