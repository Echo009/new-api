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
import { beforeEach, expect, it } from 'vitest'

import { useSystemConfigStore } from '@/stores/system-config-store'

import { Cover } from '../components/cover'

function renderCover(isAuthenticated: boolean) {
  const rootRoute = createRootRoute({ component: Outlet })
  const coverRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <Cover isAuthenticated={isAuthenticated} />,
  })
  const signInRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/sign-in',
    component: () => <div>Sign-in page</div>,
  })
  const dashboardRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/dashboard',
    component: () => <div>Dashboard page</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([coverRoute, signInRoute, dashboardRoute]),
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

it('以站点名作为标题，并只保留一个进入控制台的入口', async () => {
  renderCover(false)

  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
    'llm.echo0.cn'
  )
  expect(screen.getByRole('link', { name: 'Enter console' })).toHaveAttribute(
    'href',
    '/sign-in'
  )
})

it('已登录时入口直接指向控制台', async () => {
  renderCover(true)

  expect(
    await screen.findByRole('link', { name: 'Enter console' })
  ).toHaveAttribute('href', '/dashboard')
})

it('站点名未配置时退回当前域名，不显示上游默认名', async () => {
  useSystemConfigStore.getState().setConfig({ systemName: 'New API' })

  renderCover(false)

  const heading = await screen.findByRole('heading', { level: 1 })
  expect(heading).toHaveTextContent(window.location.host)
  expect(heading).not.toHaveTextContent('New API')
})
