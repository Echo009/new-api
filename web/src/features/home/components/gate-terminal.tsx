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
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useMediaQuery } from '@/hooks/use-media-query'
import { useSystemConfig } from '@/hooks/use-system-config'
import { DEFAULT_SYSTEM_NAME } from '@/lib/constants'

import { GateAuthForm } from './gate-auth-form'
import { GateEngine, type GatePhase, type GateTexts } from '../lib/gate-engine'

interface GateTerminalProps {
  isAuthenticated: boolean
  redirectTo?: string
}

// 终端画布上的叙事是语言无关的技术日志：固定英文 ASCII，
// 语言切换只影响 DOM 卡片，不重建引擎。
const GATE_TEXTS: GateTexts = {
  header: 'gateway console // secure session channel',
  prompt: 'operator$',
  command: 'handshake --auth',
  info: 'protocols: openai & anthropic compatible · transport: encrypted · access: private',
  progress: 'establishing secure channel, verifying route table',
  segments: [
    {
      text: '[gate] dialing private relay endpoint from operator console | link established [OK]',
      hi: true,
    },
    {
      text: 'secure channel negotiated | transport handshake complete | session keys sealed [OK]',
      hi: false,
    },
    {
      text: 'route table loaded | outbound lanes calibrated | request pipeline armed [READY]',
      hi: true,
    },
    {
      text: 'auth module online | credential verifier standing by | awaiting operator identity [WAIT]',
      hi: false,
    },
    {
      text: 'operator credentials received | verifying against access registry ...',
      hi: true,
    },
    {
      text: 'identity confirmed | session token issued | console unlocked [OK]',
      hi: false,
    },
    {
      text: 'policy: private line, invitation only | no public directory, no anonymous traffic [NOTE]',
      hi: true,
    },
    {
      text: 'all subsystems nominal | relay stays sealed until an authenticated session opens [STANDBY]',
      hi: false,
    },
  ],
  announceStarted: 'Connecting to the relay gateway...',
  announceSettled: 'Gateway settled. Enter your credentials to continue.',
}

/**
 * 终端门页：首页与登录页合一的单屏终端。
 * canvas 叙事墙由 GateEngine 驱动；凭据卡居中悬浮，按登录态
 * 切换账密表单或「进入控制台」。站点名只作 sr-only 标识。
 *
 * @author Echo009
 * @since 2026-12-19
 */
export function GateTerminal(props: GateTerminalProps) {
  const { t } = useTranslation()
  const { systemName } = useSystemConfig()

  // 站点名由管理后台配置；未配置时退回当前域名，不落到上游默认名上
  const identity =
    systemName && systemName !== DEFAULT_SYSTEM_NAME
      ? systemName
      : window.location.host

  const bodyRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const recoveryRef = useRef<HTMLElement>(null)
  const engineRef = useRef<GateEngine | null>(null)
  const [phase, setPhase] = useState<GatePhase>('wall')
  const [statusText, setStatusText] = useState('')

  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  // 引擎只建一次（画布叙事语言无关）；播报经 ref 取最新翻译
  const translateRef = useRef(t)
  translateRef.current = t

  useEffect(() => {
    const bodyEl = bodyRef.current
    const canvasEl = canvasRef.current
    const recoveryEl = recoveryRef.current
    if (!bodyEl || !canvasEl || !recoveryEl) return

    const engine = new GateEngine({
      canvas: canvasEl,
      body: bodyEl,
      recovery: recoveryEl,
      texts: GATE_TEXTS,
      onPhase: setPhase,
      // announce 值即 i18n key，播报时翻译（语言切换影响下一次播报）
      onStatus: (key: string) => setStatusText(translateRef.current(key)),
    })
    engineRef.current = engine
    return () => {
      engine.destroy()
      engineRef.current = null
    }
  }, [])

  const handleSkip = () => engineRef.current?.skipToSettled()
  const handleReplay = () => engineRef.current?.replay()

  // reduced-motion 下动画不播放，Skip/Replay 都无意义
  let cornerAction: ReactNode = null
  if (!prefersReducedMotion) {
    cornerAction =
      phase === 'settled' ? (
        <button type='button' className='term-corner-btn' onClick={handleReplay}>
          {t('Replay')}
        </button>
      ) : (
        <button type='button' className='term-corner-btn' onClick={handleSkip}>
          {t('Skip')}
        </button>
      )
  }

  return (
    <main className='gate-terminal' data-phase={phase}>
      <h1 className='term-sr-heading'>{identity}</h1>
      <div className='term-shell'>
        <div className='term-window'>
          <div className='term-body' ref={bodyRef}>
            <canvas ref={canvasRef} className='term-canvas' aria-hidden='true' />
            <section
              className='term-recovery'
              ref={recoveryRef}
              aria-label={t('Identity verification')}
            >
              <div
                className='term-recovery-inner'
                inert={phase === 'settled' ? undefined : true}
              >
                <h2 className='term-card-heading'>
                  {props.isAuthenticated
                    ? t('Session active')
                    : t('Identity verification')}
                </h2>
                <div className='term-card-rule' aria-hidden='true' />
                {props.isAuthenticated ? (
                  <>
                    <p className='term-console-note'>{t('Welcome back!')}</p>
                    <Link
                      to='/dashboard'
                      className='term-console-link'
                      tabIndex={phase === 'settled' ? undefined : -1}
                    >
                      {t('Enter console')}
                    </Link>
                  </>
                ) : (
                  <GateAuthForm redirectTo={props.redirectTo} />
                )}
              </div>
            </section>
          </div>
          {cornerAction}
        </div>
        <div className='term-sr-status' role='status' aria-live='polite'>
          {statusText}
        </div>
      </div>
    </main>
  )
}
