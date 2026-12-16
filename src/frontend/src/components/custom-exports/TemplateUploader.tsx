import { useCallback } from 'react'
import { Badge, Box, Button, Group, Paper, Stack, Text, Textarea } from '@mantine/core'
import { Upload, FileText, RotateCw } from 'lucide-react'
import { useDropzone } from 'react-dropzone'

interface TemplateUploaderProps {
  file: File | null
  onFileChange: (file: File | null) => void
  instructions: string
  onInstructionsChange: (value: string) => void
  validating: boolean
  onValidate: () => void
}

const ACCEPTED_EXTENSIONS = ['.xlsx', '.csv', '.md', '.txt']

export function TemplateUploader({
  file,
  onFileChange,
  instructions,
  onInstructionsChange,
  validating,
  onValidate,
}: TemplateUploaderProps) {
  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      onFileChange(acceptedFiles.length > 0 ? acceptedFiles[0] : null)
    },
    [onFileChange],
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: Object.fromEntries(ACCEPTED_EXTENSIONS.map((ext) => [ext, []])),
    onDrop,
    maxFiles: 1,
    maxSize: 5 * 1024 * 1024,
  })

  return (
    <Paper withBorder p="md" className="if-card">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <Upload size={18} />
            <Text fw={600}>Template</Text>
          </Group>
          <Button
            size="xs"
            variant="outline"
            leftSection={<RotateCw size={14} />}
            disabled={validating || !file}
            onClick={() => onFileChange(null)}
          >
            Remove
          </Button>
        </Group>
        <Box {...getRootProps()} style={{ border: '2px dashed var(--border-subtle)', borderRadius: 'var(--mantine-radius-md)', padding: 20, textAlign: 'center', cursor: 'pointer' }}>
          <input {...getInputProps()} />
          {isDragActive && <Text fz="xs" c="dimmed">Drop template file here</Text>}
          {!file && (
            <Stack gap="xs" align="center">
              <FileText size={24} style={{ opacity: 0.5 }} />
              <Button variant="subtle" size="xs" leftSection={<Upload size={14} />}>
                Upload template
              </Button>
              <Text fz="xs" c="dimmed">
                {ACCEPTED_EXTENSIONS.join(', ')} (max 5 MB)
              </Text>
            </Stack>
          )}
          {file && (
            <Group align="center" justify="center" wrap="wrap">
              <Text fz="sm" fw={500} lineClamp={1} title={file.name}>
                {file.name}
              </Text>
              <Badge size="xs" variant="light" color="blue">
                {(file.size / 1024).toFixed(1)} KB
              </Badge>
              <Text fz="xs" c="dimmed">{file.type || 'application/octet-stream'}</Text>
            </Group>
          )}
        </Box>
        <Textarea
          label="Custom formatting instructions"
          placeholder="e.g. preserve existing formulas; name week tabs Week 1, Week 2, ..."
          value={instructions}
          onChange={(e) => onInstructionsChange(e.currentTarget.value)}
          autosize
          minRows={3}
          maxRows={6}
        />
        <Button
          size="sm"
          color="blue"
          leftSection={<FileText size={14} />}
          disabled={!file || validating}
          loading={validating}
          onClick={onValidate}
        >
          Validate with AI
        </Button>
      </Stack>
    </Paper>
  )
}
