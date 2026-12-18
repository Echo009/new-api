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

/**
 * 单入口示意图：一条主干线分出五条上游支线。
 *
 * 动效按一个 6 秒周期编排——脉冲沿主干行进，在分叉点散成五路抵达上游，
 * 随后归于静止；prefers-reduced-motion 下由 CSS 隐藏脉冲，只留静态线图。
 */

const TRUNK_PATH = 'M12 150 H180'

const BRANCHES = [
  { path: 'M180 150 L320 44', x: 320, y: 44 },
  { path: 'M180 150 L344 92', x: 344, y: 92 },
  { path: 'M180 150 L352 150', x: 352, y: 150 },
  { path: 'M180 150 L344 208', x: 344, y: 208 },
  { path: 'M180 150 L320 256', x: 320, y: 256 },
] as const

/** 周期长度（秒）。所有关键帧都以它为单位，便于对齐。 */
const CYCLE = '6s'

/** 分支错峰起点：越靠上的支线越早出发。 */
const BRANCH_START = 0.28
const BRANCH_STAGGER = 0.03
const BRANCH_TRAVEL = 0.18

export function GateDiagram() {
  return (
    <svg
      viewBox='0 0 364 300'
      className='gate-diagram'
      role='presentation'
      aria-hidden='true'
      focusable='false'
    >
      <path className='gate-diagram-trace' d={TRUNK_PATH} />
      {BRANCHES.map((branch) => (
        <path
          key={branch.path}
          className='gate-diagram-trace'
          d={branch.path}
        />
      ))}
      {BRANCHES.map((branch) => (
        <circle
          key={`node-${branch.path}`}
          className='gate-diagram-node'
          cx={branch.x}
          cy={branch.y}
          r='2.5'
        />
      ))}

      {/* 主干脉冲：周期前 28% 走完主干，其余时间停在起点等待下一轮 */}
      <circle className='gate-diagram-pulse' r='3'>
        <animateMotion
          dur={CYCLE}
          repeatCount='indefinite'
          calcMode='linear'
          keyPoints='0;0;1;1'
          keyTimes='0;0.02;0.28;1'
          path={TRUNK_PATH}
        />
        <animate
          attributeName='opacity'
          dur={CYCLE}
          repeatCount='indefinite'
          values='0;1;1;0;0'
          keyTimes='0;0.035;0.25;0.285;1'
        />
      </circle>

      {BRANCHES.map((branch, index) => {
        const start = BRANCH_START + index * BRANCH_STAGGER
        return (
          <circle
            key={`pulse-${branch.path}`}
            className='gate-diagram-pulse'
            r='2.5'
          >
            <animateMotion
              dur={CYCLE}
              repeatCount='indefinite'
              calcMode='linear'
              keyPoints='0;0;1;1'
              keyTimes={`0;${start.toFixed(3)};${(start + BRANCH_TRAVEL).toFixed(3)};1`}
              path={branch.path}
            />
            <animate
              attributeName='opacity'
              dur={CYCLE}
              repeatCount='indefinite'
              values='0;1;1;0;0'
              keyTimes={`0;${(start + 0.015).toFixed(3)};${(start + BRANCH_TRAVEL - 0.025).toFixed(3)};${(start + BRANCH_TRAVEL + 0.01).toFixed(3)};1`}
            />
          </circle>
        )
      })}
    </svg>
  )
}
