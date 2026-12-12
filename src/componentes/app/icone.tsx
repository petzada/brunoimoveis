// Ícones de traço do app (docs/telas/icones.js: "no código, usar lucide-react com os mesmos nomes").
// Provisórios até a rodada 3D (DESIGN.md › Perguntas em aberto).
import {
  Bath,
  BedDouble,
  Bell,
  Building2,
  Car,
  ChartLine,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock,
  ExternalLink,
  FileText,
  Heart,
  House,
  Info,
  List,
  Map,
  MapPin,
  Minus,
  Pencil,
  Ruler,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
  Undo2,
  Upload,
  User,
  X,
  type LucideIcon,
} from 'lucide-react'

const ICONES = {
  check: Check,
  alerta: CircleAlert,
  menos: Minus,
  triangulo: TriangleAlert,
  doc: FileText,
  coracao: Heart,
  casa: House,
  busca: Search,
  mapa: Map,
  lista: List,
  usuario: User,
  upload: Upload,
  x: X,
  info: Info,
  direita: ChevronRight,
  esquerda: ChevronLeft,
  baixo: ChevronDown,
  sino: Bell,
  escudo: ShieldCheck,
  lapis: Pencil,
  desfazer: Undo2,
  externo: ExternalLink,
  relogio: Clock,
  predio: Building2,
  regua: Ruler,
  ajuste: SlidersHorizontal,
  grafico: ChartLine,
  pin: MapPin,
  cama: BedDouble,
  banho: Bath,
  carro: Car,
  compartilhar: Share2,
} satisfies Record<string, LucideIcon>

export type NomeDoIcone = keyof typeof ICONES

export function Icone({ nome, pequeno = false }: { nome: NomeDoIcone; pequeno?: boolean }) {
  const Componente = ICONES[nome]
  return (
    <Componente className={pequeno ? 'ico ico-sm' : 'ico'} aria-hidden="true" strokeWidth={1.75} />
  )
}
