import { APIRequestContext } from '@playwright/test';

export type FrappeApiParams = {
  request: APIRequestContext;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  endpoint: string;
  data?: unknown;
  headers?: Record<string, string>;
};

const API_BASE = process.env.API_URL || 'http://127.0.0.1:8000';

export async function frappeApiRequest({
  request,
  method,
  endpoint,
  data,
  headers = {}
}: FrappeApiParams): Promise<unknown> {
  const url = endpoint.startsWith('http')
    ? endpoint
    : `${API_BASE}/api/method/${endpoint}`;

  const response = await request.fetch(url, {
    method,
    data,
    headers: {
      'Content-Type': 'application/json',
      Host: 'hmis.frappe.local',
      ...headers
    }
  });

  if (!response.ok()) {
    const body = await response.text();
    throw new Error(`Frappe API ${method} ${endpoint} failed: ${response.status()} ${body}`);
  }

  return response.json();
}

export async function frappeGetDoc(
  request: APIRequestContext,
  doctype: string,
  name: string
): Promise<unknown> {
  const url = `${API_BASE}/api/resource/${doctype}/${name}`;
  const response = await request.get(url, {
    headers: { Host: 'hmis.frappe.local' }
  });
  if (!response.ok()) {
    throw new Error(`Failed to get ${doctype}/${name}: ${response.status()}`);
  }
  return response.json();
}

export async function frappeGetList(
  request: APIRequestContext,
  doctype: string,
  filters?: Record<string, unknown>,
  limit = 20
): Promise<unknown> {
  const params = new URLSearchParams({
    limit_page_length: String(limit),
    order_by: 'creation desc'
  });
  if (filters) {
    params.set('filters', JSON.stringify(filters));
  }
  const url = `${API_BASE}/api/resource/${doctype}?${params}`;
  const response = await request.get(url, {
    headers: { Host: 'hmis.frappe.local' }
  });
  if (!response.ok()) {
    throw new Error(`Failed to list ${doctype}: ${response.status()}`);
  }
  return response.json();
}
