/**
 * Single icon system powered by lucide-react.
 * Every icon gets an explicit width/height so SVGs never stretch to 100%.
 */
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Ban,
  Banknote,
  Bell,
  Bike,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Clock3,
  CreditCard,
  Download,
  Eye,
  FileText,
  Filter,
  Flag,
  Flame,
  Globe,
  Inbox,
  Info,
  Leaf,
  Mail,
  MapPin,
  Minus,
  NotebookPen,
  Package,
  Pencil,
  Phone,
  Play,
  Plus,
  Power,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  ShoppingCart,
  CircleDot,
  Trash2,
  TrendingUp,
  Upload,
  Usb,
  User,
  UtensilsCrossed,
  Volume2,
  Wallet,
  Wifi,
  X,
  Undo2,
  HandCoins,
  BarChart3,
  Headset,
} from "lucide-react";

const DEFAULT_SIZE = 18;

function withSize(Icon, fallbackSize = DEFAULT_SIZE) {
  return function SizedIcon({ size, width, height, className = "", strokeWidth = 2, ...props }) {
    const dim = Number(size || width || height || fallbackSize);
    return (
      <Icon
        size={dim}
        width={dim}
        height={dim}
        strokeWidth={strokeWidth}
        className={`lex-icon ${className}`.trim()}
        aria-hidden="true"
        {...props}
      />
    );
  };
}

export const SearchIcon = withSize(Search);
export const FilterIcon = withSize(Filter);
export const RefreshIcon = withSize(RefreshCw);
export const PlusIcon = withSize(Plus);
export const MinusIcon = withSize(Minus);
export const CloseIcon = withSize(X);
export const CheckIcon = withSize(Check);
export const ChevronLeftIcon = withSize(ChevronLeft);
export const ChevronRightIcon = withSize(ChevronRight);
export const ChevronDownIcon = withSize(ChevronDown);
export const ArrowLeftIcon = withSize(ArrowLeft);
export const ArrowRightIcon = withSize(ArrowRight);
export const ArrowUpIcon = withSize(ArrowUp);
export const ArrowDownIcon = withSize(ArrowDown);
export const EyeIcon = withSize(Eye);
export const PencilIcon = withSize(Pencil);
export const EditIcon = withSize(Pencil);
export const TrashIcon = withSize(Trash2);
export const PrinterIcon = withSize(Printer);
export const BanIcon = withSize(Ban);
export const ClockIcon = withSize(Clock3);
export const FlameIcon = withSize(Flame);
export const BellIcon = withSize(Bell);
export const CheckCircleIcon = withSize(CheckCircle2);
export const AlertIcon = withSize(AlertTriangle);
export const InboxIcon = withSize(Inbox);
export const UserIcon = withSize(User);
export const PhoneIcon = withSize(Phone);
export const MapPinIcon = withSize(MapPin);
export const NoteIcon = withSize(NotebookPen);
export const CalendarIcon = withSize(Calendar);
export const BanknoteIcon = withSize(Banknote);
export const CardIcon = withSize(CreditCard);
export const GlobeIcon = withSize(Globe);
export const CutleryIcon = withSize(UtensilsCrossed);
export const BagIcon = withSize(ShoppingBag);
export const BikeIcon = withSize(Bike);
export const LeafIcon = withSize(Leaf);
export const ReceiptIcon = withSize(Receipt);
export const TrendingIcon = withSize(TrendingUp);
export const WalletIcon = withSize(Wallet);
export const ChartIcon = withSize(BarChart3);
export const CartIcon = withSize(ShoppingCart);
export const StatusIcon = withSize(CircleDot);
export const ClipboardIcon = withSize(ClipboardList);
export const ReverseIcon = withSize(Undo2);
export const DownloadIcon = withSize(Download);
export const UploadIcon = withSize(Upload);
export const PowerIcon = withSize(Power);
export const FlagIcon = withSize(Flag);
export const VolumeIcon = withSize(Volume2);
export const GearIcon = withSize(Settings);
export const WifiIcon = withSize(Wifi);
export const UsbIcon = withSize(Usb);
export const CashPullIcon = withSize(HandCoins);
export const InfoIcon = withSize(Info);
export const ShieldIcon = withSize(Shield);
export const HelpIcon = withSize(CircleHelp);
export const BookIcon = withSize(BookOpen);
export const PlayIcon = withSize(Play);
export const MailIcon = withSize(Mail);
export const SupportIcon = withSize(Headset);
export const FileTextIcon = withSize(FileText);
export const PackageIcon = withSize(Package);
