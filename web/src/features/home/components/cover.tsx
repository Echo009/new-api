/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { useSystemConfig } from '@/hooks/use-system-config'
import { DEFAULT_SYSTEM_NAME } from '@/lib/constants'

import { GateDiagram } from './gate-diagram'

interface CoverProps {
  isAuthenticated: boolean
}

export function Cover(props: CoverProps) {
  const { t } = useTranslation()
  const { systemName } = useSystemConfig()

  // 站点名由管理后台配置；未配置时退回当前域名，不落到上游默认名上
  const identity =
    systemName && systemName !== DEFAULT_SYSTEM_NAME
      ? systemName
      : window.location.host

  return (
    <div className='gate-page relative flex min-h-svh flex-col overflow-hidden'>
      <div className='mx-auto flex w-full max-w-[1180px] flex-1 flex-col justify-center px-6 py-24 md:px-10 lg:flex-row lg:items-center lg:gap-20'>
        <div className='max-w-[34rem]'>
          <h1 className='gate-word text-[clamp(1.75rem,4.6vw,2.9rem)] leading-none'>
            {identity}
          </h1>

          <div
            className='mt-7 h-px w-14 bg-[var(--gate-rule-strong)]'
            aria-hidden='true'
          />

          <p className='mt-7 max-w-[30ch] text-[0.98rem] leading-[1.9] text-[var(--gate-dim)]'>
            {t('Private line, invitation only.')}
          </p>

          <Link
            to={props.isAuthenticated ? '/dashboard' : '/sign-in'}
            className='gate-cta mt-10'
          >
            {t('Enter console')}
          </Link>
        </div>

        <div className='mt-20 hidden flex-1 justify-center lg:flex'>
          <GateDiagram />
        </div>
      </div>
    </div>
  )
}
