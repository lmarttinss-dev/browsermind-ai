import { Link } from "react-router-dom";
import { HtmlMarketReport } from "./HtmlMarketReport";
import { useState, useEffect, useMemo, useRef } from "react"
import { useStore } from "@/store/useStore";
import { api, MODELS, type PipelineProduct } from "@/lib/api";
import { PROMPT_TEMPLATES } from "@/lib/prompt-templates";
import { sanitizeFilename, extractProductSlugFromResponse } from "@/lib/utils";
import { Sparkles, Send, Play, Loader2, ChevronDown, Settings, Trash2, Download, Link2, Check, MessageCircle, Search, Package, Star, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MermaidRenderer } from "@/components/MermaidRenderer";
import { rehypeSectionIds, scrollToAnchor, injectReportSummary } from "@/lib/markdown";

const MARKET_TEMPLATE_ID = "analise-oferta-demanda-concorrencia"

/** Garante que o cabeçalho do relatório tenha Categoria, URL e Data em linhas separadas */
function normalizeMarketReportHeader(report: string): string {
  // Quebra Categoria + URL + Data que estejam na mesma linha após o título
  // Ex: **Categoria:** X **URL:** Y **Data da análise:** Z
  // → cada campo em sua própria linha
  return report.replace(
    /(\*\*Categoria:\*\*[^\n]+?)\s+(\*\*URL:\*\*[^\n]+?)\s+(\*\*Data da análise:\*\*[^\n]*)/,
    "$1\n$2\n$3"
  )
}

export function ChatPanel({ marketProductId }: { marketProductId?: string }) {
  const {
    prompt, setPrompt,
    qnaContent, setQnaContent,
    selectedModel, setSelectedModel,
    response, marketDocument, marketHtml, marketSavedProductId, marketTargetProductId, isLoading, error,
    pendingActions, analyzePage, executeActions,
    history, restoreEntry, clearHistory,
    setShowSettings,
    browserTitle,
  } = useStore();

  const [activeTemplate, setActiveTemplate] = useState(marketProductId ? MARKET_TEMPLATE_ID : "")
  const [pipelineProducts, setPipelineProducts] = useState<PipelineProduct[]>([])
  const [manualProductId, setSelectedProductId] = useState("")
  const selectedProductId = marketProductId || manualProductId
  const [isSavingReport, setIsSavingReport] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null)
  const [showQnaInput, setShowQnaInput] = useState(false)
  const [productDropdownOpen, setProductDropdownOpen] = useState(false)
  const [productSearch, setProductSearch] = useState("")
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!marketProductId) return
    const template = PROMPT_TEMPLATES.find(template => template.id === MARKET_TEMPLATE_ID)
    if (template) setPrompt(template.content)
  }, [marketProductId, setPrompt])

  // Carrega produtos da esteira quando o template de mercado é selecionado
  useEffect(() => {
    if (activeTemplate === MARKET_TEMPLATE_ID && pipelineProducts.length === 0) {
      api.getPipelineProducts().then((res) => {
        const all = Object.values(res.products).flat() as PipelineProduct[]
        setPipelineProducts(all)
      }).catch(() => {})
    }
  }, [activeTemplate, pipelineProducts.length])

  // The server saves against the product captured when the analysis request starts.
  useEffect(() => {
    if (marketSavedProductId) {
      const product = pipelineProducts.find(p => p._id === marketSavedProductId)
      setSaveSuccess(`Relatório salvo em "${product?.title || 'produto selecionado'}"`)
    }
  }, [marketSavedProductId, pipelineProducts])

  const retrySaveReport = async () => {
    const productId = marketTargetProductId || selectedProductId
    if (!productId || !response || !marketDocument) return
    setIsSavingReport(true)
    try {
      await api.updateMarketReport(productId, normalizeMarketReportHeader(response), marketDocument)
      useStore.setState(state => ({
        history: state.history.map(entry => entry.marketDocument === marketDocument ? { ...entry, marketSavedProductId: productId } : entry),
        ...(state.marketDocument === marketDocument ? { marketSavedProductId: productId, error: null } : {}),
      }))
    } catch (err) {
      useStore.setState({ error: err instanceof Error ? err.message : "Não foi possível salvar o relatório." })
    } finally { setIsSavingReport(false) }
  }

  // Fecha dropdown ao clicar fora
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setProductDropdownOpen(false)
        setProductSearch("")
      }
    }
    if (productDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside)
    }
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [productDropdownOpen])

  const selectedProduct = pipelineProducts.find(p => p._id === selectedProductId)
  const filteredProducts = pipelineProducts.filter(p => {
    if (!productSearch) return true
    const q = productSearch.toLowerCase()
    return p.title.toLowerCase().includes(q)
  })

  const stageBadge = (stage: string) => {
    const map: Record<string, string> = {
      triagem: "bg-gray-200 text-gray-300",
      analise: "bg-blue-900/40 text-blue-400",
      aprovado: "bg-emerald-900/40 text-emerald-400",
      importando: "bg-amber-900/40 text-amber-400",
      concluido: "bg-purple-900/40 text-purple-400",
    }
    const labels: Record<string, string> = {
      triagem: "Triagem", analise: "Análise", aprovado: "Aprovado",
      importando: "Importando", concluido: "Concluído",
    }
    return (
      <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${map[stage] || map.triagem}`}>
        {labels[stage] || stage}
      </span>
    )
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isLoading && !isSavingReport && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      setSaveSuccess(null)
      analyzePage(activeTemplate || undefined, selectedProductId || undefined);
    }
  };

  const applyTemplate = (templateId: string) => {
    if (!templateId) return;
    const template = PROMPT_TEMPLATES.find((t) => t.id === templateId);
    if (template) {
      setPrompt(template.content);
      setActiveTemplate(templateId)
      setSelectedProductId("")
      setSaveSuccess(null)
    }
  };

  const markdownComponents = useMemo(() => ({
    a: ({ href, children }: any) => {
      if (typeof href === "string" && href.startsWith("#")) {
        return (
          <a
            href={href}
            onClick={(e) => {
              e.preventDefault()
              scrollToAnchor(href)
            }}
          >
            {children}
          </a>
        )
      }
      return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    },
    code({ className, children, ...props }: any) {
      const match = /language-(\w+)/.exec(className || "")
      if (match && match[1] === "mermaid") {
        return <MermaidRenderer chart={String(children)} />
      }
      return (
        <code className={className} {...props}>
          {children}
        </code>
      )
    },
  }), [])

  return (
    <div className="chat-panel w-[420px] min-w-[380px] flex flex-col bg-gray-800 border-l border-gray-700">
      {/* Header */}
      <div className="assistant-heading">
        <div className="flex items-center gap-2">
          <span className="assistant-icon"><Sparkles size={18}/></span>
          <div><h2>Seu copiloto de pesquisa</h2><p>Contexto que vira clareza</p></div>
        </div>
        <button
          onClick={() => setShowSettings(true)}
          className="p-1.5 rounded-md hover:bg-gray-800/10 transition-colors"
          title="Configurações"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      {/* Model selector + prompt */}
      <div className="assistant-composer p-3 space-y-2 border-b border-gray-700">
        <div className="relative">
          <select
            aria-label="Modelo de inteligência artificial" value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value as typeof selectedModel)}
            className="w-full appearance-none bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 pr-8 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-primary-500 cursor-pointer"
          >
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
          <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
        </div>

        {/* Template selector */}
        <div className="relative">
          <select
            disabled={Boolean(marketProductId)} aria-label="Modelo de análise" value={activeTemplate}
            onChange={(e) => applyTemplate(e.target.value)}
            className="w-full appearance-none bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 pr-8 text-sm text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500 cursor-pointer"
          >
            <option value="">Escolha um roteiro de análise...</option>
            {PROMPT_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
          <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
        </div>

        {/* Product selector for market analysis template */}
        {marketProductId && (
          <Link className="block text-sm text-indigo-300 underline" to={"/pipeline/" + encodeURIComponent(marketProductId) + "?tab=mercado"}>
            {selectedProduct?.title || "Produto da esteira"}
          </Link>
        )}
        {activeTemplate === MARKET_TEMPLATE_ID && !marketProductId && (
          <div className="relative" ref={dropdownRef}>
            {/* Trigger */}
            <button
              type="button"
              onClick={() => {
                setProductDropdownOpen(!productDropdownOpen)
                setProductSearch("")
              }}
              className="w-full flex items-center gap-2 bg-blue-950/50 border border-blue-800 rounded-lg px-3 py-2 pr-8 text-sm text-left focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer hover:border-blue-300 transition-colors"
            >
              {selectedProduct ? (
                <>
                  {selectedProduct.imageUrl ? (
                    <img src={selectedProduct.imageUrl} alt="" className="w-5 h-5 rounded object-cover shrink-0" />
                  ) : (
                    <Package className="w-4 h-4 text-blue-400 shrink-0" />
                  )}
                  <span className="text-gray-200 truncate">
                    {selectedProduct.title.replace(/\*+/g, "").length > 50
                      ? selectedProduct.title.replace(/\*+/g, "").slice(0, 50) + "…"
                      : selectedProduct.title.replace(/\*+/g, "")}
                  </span>
                  {stageBadge(selectedProduct.stage)}
                </>
              ) : (
                <span className="text-gray-400">Vincular a um produto da esteira (opcional)...</span>
              )}
            </button>
            {selectedProductId && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setSelectedProductId(""); setSaveSuccess(null) }}
                className="absolute right-6 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-gray-300 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <ChevronDown className={`absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 text-blue-400 pointer-events-none transition-transform ${productDropdownOpen ? "rotate-180" : ""}`} />

            {/* Dropdown panel */}
            {productDropdownOpen && (
              <div className="absolute z-50 top-full mt-1 w-full bg-gray-800 border border-gray-700 rounded-xl shadow-xl overflow-hidden">
                {/* Search input */}
                <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-700">
                  <Search className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Filtrar produtos..."
                    className="w-full text-sm text-gray-200 placeholder:text-gray-400 bg-transparent focus:outline-none"
                    autoFocus
                  />
                </div>
                {/* Product list */}
                <div className="max-h-64 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => { setSelectedProductId(""); setProductDropdownOpen(false); setProductSearch("") }}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-gray-900 transition-colors ${!selectedProductId ? "bg-blue-950/50 text-blue-300" : "text-gray-400"}`}
                  >
                    <span className="text-xs">Nenhum (sem vínculo)</span>
                  </button>
                  {filteredProducts.length === 0 ? (
                    <p className="px-3 py-4 text-xs text-gray-400 text-center">Nenhum produto encontrado</p>
                  ) : (
                    filteredProducts.map((p) => {
                      const cleanTitle = p.title.replace(/\*+/g, "")
                      const isSelected = p._id === selectedProductId
                      return (
                        <button
                          key={p._id}
                          type="button"
                          onClick={() => { setSelectedProductId(p._id); setProductDropdownOpen(false); setProductSearch(""); setSaveSuccess(null) }}
                          className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-gray-900 transition-colors border-b border-gray-700 last:border-0 ${isSelected ? "bg-blue-950/50" : ""}`}
                        >
                          {p.imageUrl ? (
                            <img src={p.imageUrl} alt="" className="w-8 h-8 rounded-md object-cover shrink-0 border border-gray-700" />
                          ) : (
                            <div className="w-8 h-8 rounded-md bg-gray-900 flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4 text-gray-400" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-gray-100 truncate leading-tight">
                              {cleanTitle}
                            </p>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              {stageBadge(p.stage)}
                              {p.score > 0 && (
                                <span className="flex items-center gap-0.5 text-[10px] text-amber-400">
                                  <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                  {p.score}
                                </span>
                              )}
                              {p.monthlySales > 0 && (
                                <span className="text-[10px] text-gray-400">{p.monthlySales} vendas/mês</span>
                              )}
                            </div>
                          </div>
                          {isSelected && (
                            <Check className="w-4 h-4 text-blue-500 shrink-0" />
                          )}
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Q&A / Opiniões — conteúdo extra fornecido pelo usuário */}
        <div>
          <button
            onClick={() => setShowQnaInput(!showQnaInput)}
            className={`flex items-center gap-2 text-xs font-medium transition-colors ${
              qnaContent ? "text-purple-400" : "text-gray-400 hover:text-gray-300"
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Perguntas, Respostas e Opiniões (colar do ML)
            {qnaContent && (
              <span className="text-[10px] font-bold bg-purple-900/40 text-purple-300 px-1.5 py-0.5 rounded-full">
                preenchido
              </span>
            )}
          </button>
          {showQnaInput && (
            <textarea
              value={qnaContent}
              onChange={(e) => setQnaContent(e.target.value)}
              placeholder="Cole aqui o conteúdo das perguntas e respostas (Q&A) e opiniões dos clientes visíveis na página do anúncio do Mercado Livre..."
              className="mt-2 w-full h-28 resize-none bg-purple-950/50 border border-purple-800 rounded-lg px-3 py-2 text-sm text-gray-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
              disabled={isLoading}
            />
          )}
        </div>

        <textarea
          aria-label="Instruções para o assistente" value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Descreva o que deseja analisar ou fazer nesta página... (Ctrl+Enter para enviar)"
          className="w-full h-24 resize-none bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500"
          disabled={isLoading}
        />

        <div className="flex gap-2">
          <button
            onClick={() => { setSaveSuccess(null); analyzePage(activeTemplate || undefined, selectedProductId || undefined) }}
            disabled={isLoading || isSavingReport || !prompt.trim()}
            className="flex-1 flex items-center justify-center gap-2 bg-primary-600 hover:bg-primary-700 disabled:bg-gray-300 disabled:cursor-not-allowed text-white text-sm font-medium py-2 px-4 rounded-lg transition-colors"
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Analisar
          </button>
          {pendingActions.length > 0 && (
            <button
              onClick={() => executeActions()}
              disabled={isLoading}
              className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white text-sm font-medium py-2 px-4 rounded-lg transition-colors"
            >
              <Play className="w-4 h-4" />
              Executar ({pendingActions.length})
            </button>
          )}
        </div>

        {/* Save status indicator */}
        {isSavingReport && (
          <div className="flex items-center gap-2 px-3 py-2 bg-blue-950/50 border border-blue-800 rounded-lg text-xs text-blue-400">
            <Loader2 className="w-3 h-3 animate-spin" />
            Salvando relatório no produto...
          </div>
        )}
        {saveSuccess && marketSavedProductId && (
          <div className="flex items-center gap-2 px-3 py-2 bg-emerald-950/50 border border-emerald-800 rounded-lg text-xs text-emerald-400">
            <Check className="w-3 h-3" />
            {marketSavedProductId && <Link className="underline" to={"/pipeline/" + encodeURIComponent(marketSavedProductId) + "?tab=mercado"}>{saveSuccess}</Link>}
          </div>
        )}
      </div>

      {/* Response */}
      <div className="flex-1 overflow-y-auto">
        {error && (
          <div className="m-3 p-3 bg-red-950/50 border border-red-800 rounded-lg">
            <p className="text-sm text-red-300">{error}</p>
          </div>
        )}

        {isLoading && !response && (
          <div className="flex flex-col items-center justify-center gap-3 p-8 text-gray-400">
            <Loader2 className="w-8 h-8 animate-spin text-primary-500" />
            <p className="text-sm">{activeTemplate === MARKET_TEMPLATE_ID ? "Aguardando os dados do AvantPro e preparando a análise..." : "Analisando página..."}</p>
          </div>
        )}

        {response && marketDocument && activeTemplate === MARKET_TEMPLATE_ID && (marketTargetProductId || selectedProductId) && !marketSavedProductId && !isLoading
          && (!marketProductId || marketTargetProductId === marketProductId) && (
          <button type="button" onClick={retrySaveReport} disabled={isSavingReport} className="mx-3 mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50">
            {isSavingReport ? "Salvando..." : "Salvar análise na esteira"}
          </button>
        )}

        {response && (marketHtml && marketDocument ? <div className="p-3"><HtmlMarketReport html={marketHtml} document={marketDocument} /></div> : (
          <div className="p-3">
            <div className="flex justify-end mb-2">
              <button
                onClick={() => {
                  const blob = new Blob([response], { type: "text/markdown;charset=utf-8" })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement("a")
                  a.href = url
                  a.download = `${extractProductSlugFromResponse(response) || sanitizeFilename(browserTitle)}.md`
                  a.click()
                  URL.revokeObjectURL(url)
                }}
                className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-primary-600 transition-colors"
                title="Baixar resposta como .md"
              >
                <Download className="w-3.5 h-3.5" />
                .md
              </button>
            </div>
            <div className="text-sm text-gray-200 leading-relaxed [&_h1]:text-lg [&_h1]:font-bold [&_h1]:text-gray-100 [&_h1]:mt-3 [&_h1]:mb-1 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-gray-100 [&_h2]:mt-2 [&_h2]:mb-1 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-gray-100 [&_h3]:mt-2 [&_h3]:mb-1 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-4 [&_ul]:mb-2 [&_ol]:list-decimal [&_ol]:pl-4 [&_ol]:mb-2 [&_li]:mb-0.5 [&_a]:text-primary-600 [&_a]:underline [&_code]:bg-gray-900 [&_code]:text-primary-700 [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-xs [&_pre]:bg-gray-900 [&_pre]:text-gray-100 [&_pre]:p-3 [&_pre]:rounded-lg [&_pre]:overflow-x-auto [&_pre]:my-2 [&_pre_code]:bg-transparent [&_pre_code]:text-gray-100 [&_pre_code]:p-0 [&_blockquote]:border-l-4 [&_blockquote]:border-primary-300 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-gray-400 [&_strong]:font-semibold [&_strong]:text-gray-100">
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                rehypePlugins={[rehypeSectionIds]}
                components={markdownComponents}
              >
                {injectReportSummary(response)}
              </ReactMarkdown>
            </div>
          </div>
        ))}

        {!response && !isLoading && !error && (
          <div className="flex flex-col items-center justify-center gap-2 p-8 text-gray-300">
            <span className="assistant-empty-icon"><Sparkles size={24}/></span>
            <p className="text-sm text-gray-400 text-center">
              Navegue para uma página e escreva um prompt para começar
            </p>
          </div>
        )}
      </div>

      {/* History */}
      {history.length > 0 && (
        <div className="border-t border-gray-700">
          <div className="flex items-center justify-between px-3 py-1.5">
            <span className="text-[10px] font-medium text-gray-400 uppercase tracking-wider">Histórico</span>
            <button onClick={clearHistory} className="text-[10px] text-red-400 hover:text-red-400 flex items-center gap-0.5">
              <Trash2 className="w-2.5 h-2.5" /> Limpar
            </button>
          </div>
          <div className="max-h-32 overflow-y-auto divide-y divide-gray-50">
            {history.slice(0, 5).map((entry) => (
              <button
                key={entry.id}
                onClick={() => restoreEntry(entry)}
                className="w-full text-left px-3 py-1.5 hover:bg-gray-900 transition-colors"
              >
                <p className="text-xs text-gray-300 truncate">{entry.prompt}</p>
                <p className="text-[10px] text-gray-400 truncate">{entry.url}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
