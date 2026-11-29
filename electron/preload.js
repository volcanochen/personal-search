'use strict'

/**
 * Electron 预加载脚本
 * ------------------------------------------------------------------
 * 通过 contextBridge 在渲染进程的安全上下文中暴露 `window.api`，
 * 仅暴露必要方法，避免直接暴露 Node / Electron 内部能力。
 */

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  /**
   * 组合搜索：可传 panels 指定执行哪些搜索路
   * （'everything' | 'onenote' | 'projects'，缺省为三路全部）。
   * 放大面板场景：先传单路快速返回，其余两路延后再传一次。
   * @param {string} keyword 关键词
   * @param {string[]} [panels] 要执行的搜索路列表
   * @returns {Promise<{everything?: {items: Array, error: string|null}, onenote?: {items: Array, error: string|null}, projects?: {items: Array, error: string|null}, errors: string[]}>}
   */
  search: (keyword, panels) => ipcRenderer.invoke('search', keyword, panels),

  /**
   * 使用系统默认程序打开文件/文件夹。
   * @param {string} filePath 完整路径
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  openPath: (filePath) => ipcRenderer.invoke('open-path', filePath),

  /**
   * 在 OneNote 中跳转到指定页面（COM NavigateTo）。
   * @param {string} pageId OneNote 页面 hierarchy object ID
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  openOneNotePage: (pageId) => ipcRenderer.invoke('open-onenote', pageId),
})
