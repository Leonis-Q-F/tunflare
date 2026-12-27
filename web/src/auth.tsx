import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowRight, KeyRound } from 'lucide-react'
import { FieldGroup } from '@/components/ui/field'
import { easeExpo } from '@/components/ui/motion'
import { api, ApiError, client, useAction } from './api'
import { Brand, Btn, Notice, Panel, TextField, value } from './shared'
import type { Auth } from './types'

export function AuthForm({ status }: { status: Auth }) {
  const setup = !status.initialized
  const [error, setError] = useState('')
  const { run, busy } = useAction()

  return (
    <main className="relative z-10 flex min-h-dvh items-center justify-center px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: easeExpo }}
        className="w-full max-w-[408px]"
      >
        <Panel className="gap-6 rounded-3xl p-7 sm:p-8">
          <div className="flex flex-col gap-4">
            <Brand />
            <h1 className="text-[22px] font-bold tracking-[-0.03em] text-foreground">
              {setup ? '初始化管理员' : '登录'}
            </h1>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget)
              const password = form.get('password')
              if (setup && password !== form.get('confirm'))
                return setError('两次输入的密码不一致。')
              setError('')
              void run(async () => {
                try {
                  await api(setup ? '/auth/setup' : '/auth/login', 'POST', {
                    username: value(form, 'username'),
                    password,
                    setup_token:
                      setup && status.requires_setup_token ? value(form, 'setup_token') : undefined,
                  })
                  await client.invalidateQueries({ queryKey: ['/auth/status'] })
                } catch (err) {
                  if (err instanceof ApiError && err.code === 'ALREADY_INITIALIZED')
                    await client.invalidateQueries({ queryKey: ['/auth/status'] })
                  setError(err instanceof Error ? err.message : '无法连接到管理面板')
                }
              })
            }}
          >
            <FieldGroup className="gap-4">
              <TextField
                label="用户名"
                name="username"
                required
                autoComplete="username"
                placeholder="admin"
              />
              <TextField
                label="密码"
                name="password"
                type="password"
                required
                autoComplete={setup ? 'new-password' : 'current-password'}
                placeholder="输入密码"
              />
              {setup && (
                <TextField
                  label="确认密码"
                  name="confirm"
                  type="password"
                  required
                  autoComplete="new-password"
                  placeholder="再次输入密码"
                />
              )}
              {setup && status.requires_setup_token && (
                <div className="flex flex-col gap-2">
                  <TextField
                    label="一次性初始化令牌"
                    name="setup_token"
                    type="password"
                    required
                    autoComplete="off"
                    placeholder="从 /data/setup.token 读取"
                  />
                  <div className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[12px] text-muted-foreground">
                    <KeyRound className="size-3.5 shrink-0 text-[var(--brand-accent)]" />
                    <span>
                      令牌路径：<code className="font-mono text-foreground">/data/setup.token</code>
                    </span>
                  </div>
                </div>
              )}
              <Notice error>{error}</Notice>
              <Btn type="submit" primary size="lg" disabled={busy} className="mt-1 w-full">
                <span>{busy ? '正在提交…' : setup ? '创建管理员' : '登录'}</span>
                {!busy && <ArrowRight className="size-4" />}
              </Btn>
            </FieldGroup>
          </form>
        </Panel>
      </motion.div>
    </main>
  )
}
