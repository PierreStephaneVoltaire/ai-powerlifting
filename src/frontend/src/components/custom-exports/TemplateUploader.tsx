import { useCallback } from 'react'
import { Badge, Box, Button, Group, Paper, Stack, Text, Textarea } from '@mantine/core'
import { FileText, RotateCw, Upload } from 'lucide-react'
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
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Group gap="xs" wrap="nowrap">
            <Upload size={18} />
            <Text fw={600}>Template</Text>
          </Group>
          {file && (
            <Button
              size="compact-xs"
              variant="subtle"
              color="red"
              leftSection={<RotateCw size={12} />}
              disabled={validating}
              onClick={() => onFileChange(null)}
            >
              Remove file
            </Button>
          )}
        </Group>
        <Box
          {...getRootProps()}
          style={{
            border: `1px dashed ${isDragActive ? 'var(--mantine-color-blue-5)' : 'var(--border-subtle)'}`,
            borderRadius: 'var(--mantine-radius-md)',
            background: isDragActive ? 'var(--mantine-color-blue-light)' : undefined,
            padding: 24,
            textAlign: 'center',
            cursor: 'pointer',
          }}
        >
          <input {...getInputProps()} />
          <Stack gap="xs" align="center">
            <FileText size={28} style={{ opacity: 0.5 }} />
            {file ? (
              <>
                <Text fz="sm" fw={500} style={{ overflowWrap: 'anywhere' }}>
                  {file.name}
                </Text>
                <Group gap="xs" wrap="wrap" justify="center">
                  <Badge size="sm" variant="light" color="blue">
                    {(file.size / 1024).toFixed(1)} KB
                  </Badge>
                  <Text fz="xs" c="dimmed">
                    Drop a new file to replace it
                  </Text>
                </Group>
              </>
            ) : (
              <>
                <Text fz="sm" fw={500}>
                  {isDragActive ? 'Drop the template here' : 'Drag & drop or click to upload'}
                </Text>
                <Text fz="xs" c="dimmed">
                  {ACCEPTED_EXTENSIONS.join(' · ')} — max 5 MB
                </Text>
              </>
            )}
          </Stack>
        </Box>
        <Stack gap="xs">
          <Text fz="sm" fw={500}>
            Formatting instructions (optional)
          </Text>
          <Textarea
            placeholder="Add any preferences for the export, such as week tab names. Leave blank to let AI infer the layout."
            value={instructions}
            onChange={(e) => onInstructionsChange(e.currentTarget.value)}
            autosize
            minRows={3}
            maxRows={6}
          />
        </Stack>
        <Button
          fullWidth
          color="blue"
          leftSection={<FileText size={16} />}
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

