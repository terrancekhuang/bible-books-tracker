// Every icon in the app comes from Phosphor (https://phosphoricons.com), under the app's own names.
// Imported per file: the package root makes the dev server process all 9,000+ modules.
import type { Icon } from '@phosphor-icons/react/dist/lib/types'
import { ScrollIcon } from '@phosphor-icons/react/dist/csr/Scroll'
import { BankIcon } from '@phosphor-icons/react/dist/csr/Bank'
import { MusicNotesIcon } from '@phosphor-icons/react/dist/csr/MusicNotes'
import { MegaphoneIcon } from '@phosphor-icons/react/dist/csr/Megaphone'
import { WindIcon } from '@phosphor-icons/react/dist/csr/Wind'
import { CrossIcon } from '@phosphor-icons/react/dist/csr/Cross'
import { ChurchIcon } from '@phosphor-icons/react/dist/csr/Church'
import { EnvelopeSimpleIcon } from '@phosphor-icons/react/dist/csr/EnvelopeSimple'
import { FeatherIcon } from '@phosphor-icons/react/dist/csr/Feather'
import { BookOpenTextIcon } from '@phosphor-icons/react/dist/csr/BookOpenText'

export { FlameIcon } from '@phosphor-icons/react/dist/csr/Flame'
export { CalendarBlankIcon as CalendarIcon } from '@phosphor-icons/react/dist/csr/CalendarBlank'
export { BookOpenTextIcon as BookOpenIcon } from '@phosphor-icons/react/dist/csr/BookOpenText'
export { TrophyIcon } from '@phosphor-icons/react/dist/csr/Trophy'
export { StarIcon } from '@phosphor-icons/react/dist/csr/Star'
export { TargetIcon } from '@phosphor-icons/react/dist/csr/Target'
export { HouseIcon as HomeIcon } from '@phosphor-icons/react/dist/csr/House'
export { UserIcon } from '@phosphor-icons/react/dist/csr/User'
export { PencilSimpleIcon as PencilIcon } from '@phosphor-icons/react/dist/csr/PencilSimple'
export { CloudCheckIcon } from '@phosphor-icons/react/dist/csr/CloudCheck'
export { CloudSlashIcon as CloudOffIcon } from '@phosphor-icons/react/dist/csr/CloudSlash'
export { CloudArrowUpIcon as CloudPendingIcon } from '@phosphor-icons/react/dist/csr/CloudArrowUp'
export { ArrowsDownUpIcon as SwapIcon } from '@phosphor-icons/react/dist/csr/ArrowsDownUp'
export { ArrowsClockwiseIcon as RefreshIcon } from '@phosphor-icons/react/dist/csr/ArrowsClockwise'
export { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle'
export { CheckIcon } from '@phosphor-icons/react/dist/csr/Check'
export { XIcon } from '@phosphor-icons/react/dist/csr/X'
export { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft'
export { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight'
export { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft'
export { ArrowRightIcon } from '@phosphor-icons/react/dist/csr/ArrowRight'
export { ExportIcon as ShareIcon } from '@phosphor-icons/react/dist/csr/Export'
export { DotsThreeVerticalIcon as MenuIcon } from '@phosphor-icons/react/dist/csr/DotsThreeVertical'

const CATEGORY_ICONS: Record<string, Icon> = {
  'Law': ScrollIcon,
  'History': BankIcon, // a columned hall, for the kingdoms
  'Poetry': MusicNotesIcon, // the Psalms are songs
  'Major Prophets': MegaphoneIcon, // proclamation
  'Minor Prophets': WindIcon, // "they sow the wind" — Hosea 8:7
  'Gospels': CrossIcon,
  'Church History': ChurchIcon,
  "Paul's Epistles": EnvelopeSimpleIcon, // letters
  'General Epistles': FeatherIcon, // a quill
}

export function CategoryIcon({ category, size = 16 }: { category: string; size?: number }) {
  const Glyph = CATEGORY_ICONS[category] ?? BookOpenTextIcon
  return <Glyph size={size} />
}
