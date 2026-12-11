import {
    Bars3BottomLeftIcon,
    CalendarIcon,
    CheckCircleIcon,
    ClockIcon,
    CodeBracketIcon,
    CubeIcon,
    FingerPrintIcon,
    HashtagIcon,
    ListBulletIcon
} from '@heroicons/vue/24/outline'
import type { Component } from 'vue'

import type { ColumnKind } from '@/utils/tables/columnTypes'

export const columnKindIcons: Record<ColumnKind, Component> = {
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
    list: ListBulletIcon
}
