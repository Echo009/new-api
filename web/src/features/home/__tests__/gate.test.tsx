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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'

import { useSystemConfigStore } from '@/stores/system-config-store'

import { GateTerminal } from '../components/gate-terminal'

// jsdom 没有 canvas 2d 上下文：给引擎一个无副作用的 stub，
// 让 reduced-motion（测试环境恒定开启）静帧路径可以完整走完。
beforeAll(() => {
  const ctxStub = {
    measureText: () => ({ width: 8 }),
    fillText: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    setTransform: vi.fn(),
  } as unknown as CanvasRenderingContext2D
  HTMLCanvasElement.prototype.getContext = vi.fn(
    () => ctxStub
  ) as unknown as HTMLCanvasElement['getContext']
})

function renderGate(isAuthenticated: boolean) {
  const rootRoute = createRootRoute({ component: Outlet })
  const gateRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => (
      <GateTerminal isAuthenticated={isAuthenticated} redirectTo='/dashboard' />
    ),
  })
  const dashboardRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/dashboard',
    component: () => <div>Dashboard page</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([gateRoute, dashboardRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  useSystemConfigStore.getState().setConfig({ systemName: 'llm.echo0.cn' })
})

it('渲染 main 语义容器，站点名只出现在标题栏，登录卡只保留账密入口', async () => {
  renderGate(false)

  // reduced-motion（测试环境恒定）下引擎直接落定，凭据卡可见可交互
  expect(await screen.findByRole('main')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'llm.echo0.cn'
  )
  expect(
    screen.getByRole('textbox', { name: 'Username or Email' })
  ).toBeEnabled()
  expect(screen.getByLabelText('Password')).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  // 账密之外的一律不出现
  expect(
    screen.queryByRole('button', { name: 'Sign in with Passkey' })
  ).not.toBeInTheDocument()
})

it('已登录时卡片区切换为进入控制台的入口', async () => {
  renderGate(true)

  expect(
    await screen.findByRole('link', { name: 'Enter console' })
  ).toHaveAttribute('href', '/dashboard')
  expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
})

it('站点名未配置时退回当前域名，不显示上游默认名', async () => {
  useSystemConfigStore.getState().setConfig({ systemName: 'New API' })

  renderGate(false)

  const heading = await screen.findByRole('heading', { level: 1 })
  expect(heading).toHaveTextContent(window.location.host)
  expect(heading).not.toHaveTextContent('New API')
})
