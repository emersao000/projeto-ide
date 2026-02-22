import { Button } from '../ui'

interface ActionButtonsProps {
  onShare?: () => void
  onUpgrade?: () => void
  onPublish?: () => void
  showShare?: boolean
  showUpgrade?: boolean
  showPublish?: boolean
}

export function ActionButtons({
  onShare,
  onUpgrade,
  onPublish,
  showShare = true,
  showUpgrade = true,
  showPublish = true,
}: ActionButtonsProps) {
  return (
    <div className="action-buttons-group">
      {showShare && (
        <Button
          size="sm"
          variant="success"
          onClick={onShare}
          title="Share project"
        >
          Share
        </Button>
      )}

      {showUpgrade && (
        <Button
          size="sm"
          variant="upgrade"
          onClick={onUpgrade}
          title="Upgrade subscription"
        >
          Upgrade
        </Button>
      )}

      {showPublish && (
        <Button
          size="sm"
          variant="publish"
          onClick={onPublish}
          title="Publish project"
        >
          Publish
        </Button>
      )}
    </div>
  )
}
