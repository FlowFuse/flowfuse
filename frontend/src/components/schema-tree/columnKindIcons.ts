import {
    Bars3BottomLeftIcon,
    CalendarIcon,
    CheckCircleIcon,
    ClockIcon,
    CodeBracketIcon,
    CubeIcon,
    FingerPrintIcon,
    HashtagIcon,
    ListBulletIcon,
    TagIcon
} from '@heroicons/vue/24/outline'
import type { Component } from 'vue'

import type { ColumnKind } from '@/utils/tables/columnTypes'

// QuestDB symbols are interned strings, shown apart from plain text
export type SchemaTreeColumnKind = ColumnKind | 'symbol'

export const columnKindIcons: Record<SchemaTreeColumnKind, Component> = {
    text: Bars3BottomLeftIcon,
    number: HashtagIcon,
    boolean: CheckCircleIcon,
    date: CalendarIcon,
    time: ClockIcon,
    timestamp: ClockIcon,
    timestamptz: ClockIcon,
    json: CodeBracketIcon,
    uuid: FingerPrintIcon,
    binary: CubeIcon,
    list: ListBulletIcon,
    symbol: TagIcon
}
