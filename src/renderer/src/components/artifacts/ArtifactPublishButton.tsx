import type { RefObject } from 'react'
import type { ArtifactWriteRequest } from '../../../../shared/artifacts/artifacts'
import type { Button } from '@/components/ui/button'

export function ArtifactPublishButton(
  _props: {
    sourceKey: string
    createRequest: () => Promise<ArtifactWriteRequest>
    className?: string
    /** For a toolbar whose other buttons use a different style. */
    variant?: React.ComponentProps<typeof Button>['variant']
    size?: React.ComponentProps<typeof Button>['size']
    disabled?: boolean
  } & (
    | { anchorRef?: never; open?: never; onOpenChange?: never }
    | {
        anchorRef?: RefObject<HTMLButtonElement | null>
        open: boolean
        onOpenChange: (open: boolean) => void
      }
  )
): React.JSX.Element | null {
  // Artifact sharing depends on upstream Orca Cloud accounts and is disabled in ZGFA.
  return null
}
