import { IconPhotoPlus, IconTrash } from '@tabler/icons-react'
import defaultLogo from './assets/logo-screen.png'

interface Props {
  /** The church's own logo, or null when the Song and Scripture logo is in use. */
  logo: string | null
  onChoose: () => void
  onRemove: () => void
}

/** The popover under the Logo button: see what the Logo screen shows, and swap it for the church's own. */
export function LogoMenu({ logo, onChoose, onRemove }: Props): React.JSX.Element {
  return (
    <div className="popover logo-popover" role="dialog" aria-label="Logo">
      <div className="logo-preview">
        <img src={logo ?? defaultLogo} alt="" />
      </div>
      <span className="muted">{logo ? 'Showing your church logo.' : 'Showing the Song and Scripture logo. Add your own to replace it.'}</span>
      <div className="popover-actions">
        <button className="btn small primary" onClick={onChoose}>
          <IconPhotoPlus size={14} /> {logo ? 'Change logo…' : 'Add your logo…'}
        </button>
        {logo && (
          <button className="btn small" onClick={onRemove}>
            <IconTrash size={14} /> Remove
          </button>
        )}
      </div>
    </div>
  )
}
