import { useState } from 'react'
import { Disclosure } from '@/components/ui/motion'
import type { Options, Origin, Patch } from './types'
import { SelectField, TextField, value } from './shared'

type FieldSpec = [keyof Options, string, 'text' | 'number' | 'boolean']

const commonFields: FieldSpec[] = [
  ['no_tls_verify', '跳过 HTTPS 证书校验', 'boolean'],
  ['http_host_header', 'HTTP Host 头', 'text'],
  ['connect_timeout', '连接超时（秒）', 'number'],
]

const probeExtraFields: FieldSpec[] = [
  ['origin_server_name', 'TLS SNI', 'text'],
  ['ca_pool', '自定义 CA 路径', 'text'],
]

const extraFields: FieldSpec[] = [
  ...probeExtraFields,
  ['tls_timeout', 'TLS 超时（秒）', 'number'],
  ['keep_alive_timeout', 'Keep-Alive 超时（秒）', 'number'],
  ['tcp_keep_alive', 'TCP Keep-Alive（秒）', 'number'],
  ['keep_alive_connections', '最大空闲连接数', 'number'],
  ['disable_chunked_encoding', '禁用分块传输', 'boolean'],
  ['http2_origin', 'HTTP/2 回源', 'boolean'],
  ['no_happy_eyeballs', '禁用 Happy Eyeballs', 'boolean'],
  ['proxy_type', '代理类型', 'text'],
]

const probeFields: FieldSpec[] = [...commonFields, ...probeExtraFields]
const fields: FieldSpec[] = [...commonFields, ...extraFields]

function renderField([key, label, type]: FieldSpec, origin?: Origin) {
  return type === 'boolean' ? (
    <SelectField
      key={key}
      showLabel
      label={label}
      name={key}
      defaultValue={String(origin?.[key] ?? '')}
      options={{ '': '默认', true: '启用', false: '禁用' }}
    />
  ) : (
    <TextField
      key={key}
      name={key}
      type={type}
      min={type === 'number' ? 0 : undefined}
      step={type === 'number' ? 1 : undefined}
      label={label}
      defaultValue={String(origin?.[key] ?? '')}
      placeholder="默认"
    />
  )
}

export function OriginFields({ origin, probe }: { origin?: Origin; probe: boolean }) {
  const hasExistingExtra = extraFields.some(([k]) => origin?.[k] != null)
  const [moreOpen, setMoreOpen] = useState(hasExistingExtra)

  if (probe) {
    return <>{probeFields.map((spec) => renderField(spec, origin))}</>
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {commonFields.map((spec) => renderField(spec, origin))}
      </div>
      <Disclosure
        title="更多回源参数"
        open={moreOpen}
        onOpenChange={setMoreOpen}
        className="bg-[var(--surface)]"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {extraFields.map((spec) => renderField(spec, origin))}
        </div>
      </Disclosure>
    </div>
  )
}

export function originPatch(form: FormData, origin?: Origin): Omit<Patch, 'service'> {
  const origin_request_patch: Partial<Options> = {}
  const clear_origin_request_fields: (keyof Options)[] = []
  for (const [key, , type] of fields) {
    if (!form.has(key)) continue
    if (form.get(key) === String(origin?.[key] ?? '')) continue
    const raw = value(form, key)
    if (!raw) {
      clear_origin_request_fields.push(key)
      continue
    }
    Object.assign(origin_request_patch, {
      [key]: type === 'boolean' ? raw === 'true' : type === 'number' ? Number(raw) : raw,
    })
  }
  return {
    ...(Object.keys(origin_request_patch).length ? { origin_request_patch } : {}),
    ...(clear_origin_request_fields.length ? { clear_origin_request_fields } : {}),
  }
}

export function probeOptions(origin: Origin) {
  return Object.fromEntries(
    probeFields.filter(([k]) => origin?.[k] != null).map(([k]) => [k, origin[k]]),
  )
}
