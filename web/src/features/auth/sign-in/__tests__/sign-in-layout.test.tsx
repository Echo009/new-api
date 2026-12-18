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
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'

import { SignIn } from '../index'

function renderSignIn() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const rootRoute = createRootRoute({ component: Outlet })
  const authRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/(auth)',
  })
  const signInRoute = createRoute({
    getParentRoute: () => authRoute,
    path: '/sign-in',
    component: SignIn,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([authRoute.addChildren([signInRoute])]),
    history: createMemoryHistory({ initialEntries: ['/(auth)/sign-in'] }),
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: {
        register_enabled: false,
        self_use_mode_enabled: true,
        password_login_enabled: true,
      },
    },
  } as never)
})

it('登录页只留账号、密码与登录入口，不出现页面标题与找回密码链接', async () => {
  renderSignIn()

  expect(await screen.findByLabelText('Username or Email')).toBeInTheDocument()
  expect(screen.getByLabelText('Password')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()

  expect(screen.queryByRole('heading')).toBeNull()
  expect(screen.queryByRole('link', { name: 'Forgot password?' })).toBeNull()
  // 注册入口是否出现取决于站点配置，等状态到位后再断言
  await waitFor(() =>
    expect(screen.queryByRole('link', { name: 'Sign up' })).toBeNull()
  )
})
