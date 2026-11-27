import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bot, Box, Check, CheckCircle2, ChevronRight, Copy, Download, FileText, FolderOpen,
  Layers3, LoaderCircle, MessageSquare, MoreHorizontal, Search, Send, Sparkles,
  Square, Sun, Trash2, UploadCloud, X, Zap,
} from 'lucide-react'

// Relative URLs use the Vite proxy during development. Set VITE_API_BASE_URL to
// an absolute backend URL (for example https://api.example.com/api/v1) in deployment.
const API = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '')
const BACKEND_ORIGIN = API.startsWith('http') ? API.replace(/\/api\/v1$/, '') : ''
const templates = [
  { icon: '📄', title: 'Summarize Key Points', prompt: 'Summarize the key points and executive highlights of these documents.' },
  { icon: '❓', title: 'Interview / Q&A Insights', prompt: 'What are the most critical questions and answers covered in these documents?' },
  { icon: '📝', title: 'Action Items & Deadlines', prompt: 'List all actionable takeaways, deadlines, and responsibilities mentioned.' },
  { icon: '🔍', title: 'Technical Concepts', prompt: 'Explain the main technical concepts and architecture described in these documents.' },
]

const formatSize = (bytes = 0) => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
const formatDate = (date) => date ? new Date(date).toLocaleDateString() : '—'
const formatTime = (date) => date ? new Date(date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''
const formatDuration = (milliseconds) => milliseconds == null ? '—' : milliseconds < 1000 ? `${milliseconds} ms` : `${(milliseconds / 1000).toFixed(2)} s`
const statusClass = (status) => ({ INDEXED: 'success', FAILED: 'danger', PROCESSING: 'processing', UPLOADING: 'processing' }[status] || 'muted')

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, options)
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error(payload?.message || 'Something went wrong. Please try again.')
  return payload?.data ?? payload
}

async function readSseStream(response, onToken) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const emitEvent = (event) => {
    const payload = event.split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      // Do not trim after `data:`: model tokens frequently begin with a space.
      .map((line) => line.replace(/^data:/, ''))
      .join('\n')
    if (payload && payload !== '[DONE]') onToken(payload)
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const events = buffer.split(/\r?\n\r?\n/)
    buffer = events.pop() || ''
    events.forEach(emitEvent)
  }
  buffer += decoder.decode()
  if (buffer.trim()) emitEvent(buffer)
}

function App() {
  const [documents, setDocuments] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [filter, setFilter] = useState('')
  const [messages, setMessages] = useState([])
  const [question, setQuestion] = useState('')
  const [loadingChat, setLoadingChat] = useState(false)
  const [stream, setStream] = useState(true)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [details, setDetails] = useState(null)
  const [notice, setNotice] = useState('')
  const abortController = useRef(null)
  const conversationEnd = useRef(null)

  const loadDocuments = async () => {
    try { setDocuments(await request('/documents')) }
    catch (error) { setNotice(`Unable to load documents: ${error.message}`) }
  }
  useEffect(() => { loadDocuments() }, [])
  useEffect(() => { const handler = (event) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen(true) } }; window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler) }, [])
  useEffect(() => { conversationEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages, loadingChat])
  useEffect(() => () => abortController.current?.abort(), [])

  const selected = documents.find((document) => document.id === selectedId)
  const visibleDocuments = useMemo(() => documents.filter((document) => document.filename.toLowerCase().includes(filter.toLowerCase())), [documents, filter])

  const deleteDocument = async (document) => {
    if (!window.confirm(`Delete "${document.filename}" and its indexed vector chunks? This cannot be undone.`)) return
    try {
      await request(`/documents/${document.id}`, { method: 'DELETE' })
      if (selectedId === document.id) setSelectedId(null)
      if (details?.id === document.id) setDetails(null)
      await loadDocuments()
    } catch (error) {
      setNotice(`Could not delete ${document.filename}: ${error.message}`)
    }
  }

  const sendQuestion = async (text = question) => {
    const trimmed = text.trim()
    if (!trimmed || loadingChat) return
    const startedAt = performance.now()
    const userMessage = { id: crypto.randomUUID(), role: 'user', text: trimmed, createdAt: new Date() }
    setMessages((current) => [...current, userMessage]); setQuestion(''); setLoadingChat(true)
    const body = { question: trimmed, documentId: selectedId || null, topK: 5 }
    try {
      if (stream) {
        abortController.current = new AbortController()
        const response = await fetch(`${API}/chat/stream`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify(body), signal: abortController.current.signal })
        if (!response.ok || !response.body) throw new Error('Streaming response failed')
        const assistantMessage = { id: crypto.randomUUID(), role: 'assistant', text: '', citations: [], streaming: true, requestTimeMs: null, responseTimeMs: null, createdAt: new Date() }
        setMessages((current) => [...current, assistantMessage])
        await readSseStream(response, (token) => {
          setMessages((current) => current.map((message) => message.id === assistantMessage.id ? {
            ...message,
            text: message.text + token,
            requestTimeMs: message.requestTimeMs ?? Math.round(performance.now() - startedAt),
          } : message))
        })
        setMessages((current) => current.map((message) => message.id === assistantMessage.id ? {
          ...message,
          streaming: false,
          responseTimeMs: Math.round(performance.now() - startedAt),
        } : message))
      } else {
        const answer = await request('/chat/query', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        setMessages((current) => [...current, {
          id: crypto.randomUUID(), role: 'assistant', text: answer.answer, citations: answer.citations || [],
          requestTimeMs: Math.round(performance.now() - startedAt), responseTimeMs: answer.responseTimeMs, createdAt: new Date(),
        }])
      }
    } catch (error) {
      if (error.name !== 'AbortError') setMessages((current) => [...current, { id: crypto.randomUUID(), role: 'assistant', error: true, text: error.message, createdAt: new Date() }])
    } finally { abortController.current = null; setLoadingChat(false) }
  }

  const stopStreaming = () => abortController.current?.abort()

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><FolderOpen size={28} /></div><div><div className="brand-title">DocMind <span><Sparkles size={16} /> AI RAG</span></div><p>Spring AI • PostgreSQL pgvector • Ollama</p></div></div>
      <button className="scope-pill" onClick={() => setSelectedId(null)}><span className="dot" /> Scope: <strong>{selected ? selected.filename : `All Documents (${documents.length})`}</strong></button>
      <div className="top-actions"><button className="search-trigger" onClick={() => setSearchOpen(true)}><Search size={20} /> Search Chunks <kbd>⌘ K</kbd></button><a href={`${BACKEND_ORIGIN}/swagger-ui/index.html`} target="_blank" rel="noreferrer">Swagger API ↗</a><button className="sun"><Sun size={22} /></button></div>
    </header>
    <aside className="sidebar">
      <div className="side-title"><Box size={26} /><div><h2>Knowledge Base</h2><p>Indexed vector documents</p></div></div>
      <button className="upload-zone" onClick={() => setUploadOpen(true)}><UploadCloud size={34} /><strong><span>Upload document</span> or drag here</strong><small>PDF, Word, Markdown, TXT, CSV (max 25MB)</small></button>
      <button className={`all-docs ${!selectedId ? 'active' : ''}`} onClick={() => setSelectedId(null)}><FileText size={22} /><div><strong>All Documents</strong><span>Search across complete corpus</span></div><b>{documents.length}</b></button>
      <label className="filter"><Search size={18} /><input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter files…" /></label>
      <div className="documents-label"><span>DOCUMENTS ({visibleDocuments.length})</span><span>STATUS</span></div>
      <div className="document-list">{visibleDocuments.map((document) => <div className={`doc-card ${selectedId === document.id ? 'selected' : ''}`} key={document.id} role="button" tabIndex="0" onClick={() => setSelectedId(document.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setSelectedId(document.id) }}><FileText size={21} /><div className="doc-info"><strong title={document.filename}>{document.filename}</strong><span>{formatSize(document.fileSize)} • {document.totalPages || 0}p</span><div><span><Layers3 size={15} /> {document.totalChunks || 0} chunks</span><em className={statusClass(document.status)}><CheckCircle2 size={15} /> {document.status}</em></div></div><button className="sidebar-details" aria-label={`View ${document.filename} details`} title="View details" onClick={(event) => { event.stopPropagation(); setDetails(document) }}><MoreHorizontal size={18} /></button><button className="sidebar-delete" aria-label={`Delete ${document.filename}`} title="Delete document" onClick={(event) => { event.stopPropagation(); deleteDocument(document) }}><Trash2 size={17} /></button></div>)}</div>
    </aside>
    <main className="workspace">
      <div className="context-bar"><span><i className="dot green" /> Context: <strong>{selected ? selected.filename : 'All Uploaded Documents'}</strong></span><div><div className="response-mode" role="group" aria-label="Response mode"><span>Response mode</span><button type="button" className={!stream ? 'active' : ''} aria-pressed={!stream} disabled={loadingChat} onClick={() => setStream(false)}>Normal</button><button type="button" className={stream ? 'active' : ''} aria-pressed={stream} disabled={loadingChat} onClick={() => setStream(true)}>Streaming</button></div><button onClick={() => setMessages([])}>Clear</button></div></div>
      {notice && <div className="notice">{notice}<button onClick={() => setNotice('')}><X size={16} /></button></div>}
      <section className={`conversation ${messages.length ? 'has-messages' : ''}`}>
        {messages.length === 0 ? <Welcome onTemplate={sendQuestion} /> : messages.map((message) => <Message key={message.id} message={message} />)}
        {loadingChat && !messages.at(-1)?.streaming && <div className="typing"><span className="thinking-orb"><Sparkles size={14} /></span><span>Searching your knowledge base <i /><i /><i /></span></div>}
        <div ref={conversationEnd} />
      </section>
      <Composer question={question} setQuestion={setQuestion} onSend={sendQuestion} onStop={stopStreaming} disabled={loadingChat} selected={selected} stream={stream} />
    </main>
    {uploadOpen && <UploadModal onClose={() => setUploadOpen(false)} onDone={() => { setUploadOpen(false); loadDocuments() }} />}
    {searchOpen && <SearchModal documentId={selectedId} onClose={() => setSearchOpen(false)} onInspect={(document) => { const found = documents.find((item) => item.id === document); if (found) setDetails(found) }} />}
    {details && <DetailsModal document={details} onClose={() => setDetails(null)} onChat={() => { setSelectedId(details.id); setDetails(null) }} onDelete={() => deleteDocument(details)} />}
  </div>
}

function Welcome({ onTemplate }) { return <div className="welcome"><div className="hero-icon"><Sparkles size={44} /></div><h1>DocMind AI Document Assistant</h1><p>Upload PDF reports, Word files, or notes and chat naturally with grounded facts, source citations, and page numbers.</p><div className="templates">{templates.map((template) => <button key={template.title} onClick={() => onTemplate(template.prompt)}><span>{template.icon}</span><strong>{template.title}</strong><p>{template.prompt}</p><ChevronRight size={19} /></button>)}</div></div> }
function Message({ message }) { const [copied, setCopied] = useState(false); const copy = async () => { await navigator.clipboard.writeText(message.text); setCopied(true); setTimeout(() => setCopied(false), 1600) }; return <article className={`message ${message.role} ${message.error ? 'error' : ''}`}><div className="avatar">{message.role === 'user' ? 'You' : <Bot size={21} />}</div><div className="message-body"><div className="message-meta"><span>{message.role === 'user' ? 'You' : 'DocMind'}</span><time dateTime={new Date(message.createdAt).toISOString()}>{formatTime(message.createdAt)}</time>{message.role === 'assistant' && !message.streaming && message.text && <button onClick={copy} title="Copy response">{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy'}</button>}</div><p>{message.text || <span className="streaming-cursor">Thinking</span>}</p>{message.streaming && <div className="stream-status"><Zap size={14} /> Streaming response</div>}{message.role === 'assistant' && (message.requestTimeMs != null || message.responseTimeMs != null) && <div className="timings"><span>Request <b>{formatDuration(message.requestTimeMs)}</b></span>{message.responseTimeMs != null && <span>Response <b>{formatDuration(message.responseTimeMs)}</b></span>}</div>}{message.citations?.length > 0 && <div className="citations">{message.citations.slice(0, 5).map((citation, index) => <span key={index}><FileText size={14} /> {citation.fileName}{citation.pageNumber ? ` · p.${citation.pageNumber}` : ''}</span>)}</div>}</div></article> }
function Composer({ question, setQuestion, onSend, onStop, disabled, selected, stream }) { const textarea = useRef(null); const submit = () => onSend(); return <div className="composer"><div className="composer-top"><span><FileText size={14} /> {selected ? selected.filename : 'All uploaded documents'}</span><span className={stream ? 'live' : ''}><i /> {stream ? 'Live streaming' : 'Standard response'}</span></div><div className="composer-input"><textarea ref={textarea} value={question} disabled={disabled} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submit() } }} placeholder="Ask a question about your documents…" rows="1" />{disabled ? <button className="stop" onClick={onStop} title="Stop generating"><Square size={17} /> Stop</button> : <button className="send" disabled={!question.trim()} onClick={submit}><Send size={21} /></button>}</div><p>Press <kbd>Enter</kbd> to send, <kbd>Shift+Enter</kbd> for newline <span><Zap size={16} /> Grounded RAG</span></p></div> }

function UploadModal({ onClose, onDone }) { const [files, setFiles] = useState([]); const [progress, setProgress] = useState({}); const [dragging, setDragging] = useState(false); const input = useRef(null)
  const choose = (list) => setFiles(Array.from(list).filter((file) => file.size <= 25 * 1024 * 1024))
  const upload = async () => { for (const file of files) { setProgress((old) => ({ ...old, [file.name]: 15 })); const body = new FormData(); body.append('file', file); try { const xhr = new XMLHttpRequest(); const result = await new Promise((resolve, reject) => { xhr.upload.onprogress = (event) => { if (event.lengthComputable) setProgress((old) => ({ ...old, [file.name]: Math.round((event.loaded / event.total) * 90) })) }; xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve(xhr.responseText) : reject(new Error('Upload failed')); xhr.onerror = () => reject(new Error('Network error')); xhr.open('POST', `${API}/documents/upload`); xhr.send(body) }); JSON.parse(result); setProgress((old) => ({ ...old, [file.name]: 100 })) } catch (error) { setProgress((old) => ({ ...old, [file.name]: 'error' })) } } setTimeout(onDone, 550) }
  return <Modal onClose={onClose}><div className="modal-head"><div><UploadCloud /><h2>Upload documents</h2></div><button onClick={onClose}><X /></button></div><div className={`drop-area ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); choose(event.dataTransfer.files) }} onClick={() => input.current.click()}><UploadCloud size={42} /><h3>Drop files here or browse</h3><p>Upload one or more PDFs, Word documents, markdown, text, or CSV files.</p><input ref={input} type="file" multiple accept=".pdf,.doc,.docx,.md,.txt,.csv" onChange={(event) => choose(event.target.files)} /></div>{files.length > 0 && <div className="upload-files">{files.map((file) => <div key={file.name}><FileText /><span><strong>{file.name}</strong><small>{formatSize(file.size)}</small></span>{progress[file.name] === 'error' ? <em>Failed</em> : progress[file.name] ? <div className="progress"><i style={{ width: `${progress[file.name]}%` }} /></div> : <button onClick={() => setFiles((all) => all.filter((item) => item !== file))}><X size={17} /></button>}</div>)}</div>}<div className="modal-footer"><button className="secondary" onClick={onClose}>Cancel</button><button className="primary" onClick={upload} disabled={!files.length}>Upload & Index {files.length ? `(${files.length})` : ''}</button></div></Modal> }

function SearchModal({ documentId, onClose, onInspect }) { const [query, setQuery] = useState(''); const [results, setResults] = useState([]); const [loading, setLoading] = useState(false)
  const search = async (event) => { event?.preventDefault(); if (!query.trim()) return; setLoading(true); try { const data = await request('/chat/search/similarity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, documentId, topK: 8 }) }); setResults(data.matches || []) } finally { setLoading(false) } }
  return <Modal onClose={onClose} wide><div className="modal-head"><div><Search /><h2>Semantic Vector Similarity Search</h2></div><button onClick={onClose}><X /></button></div><form className="semantic-input" onSubmit={search}><Search size={22} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search concepts, clauses, or facts across vector chunks…" /><button className="primary" disabled={!query || loading}>{loading ? 'Searching…' : 'Search'}</button></form><div className="search-results">{!results.length && !loading && <div className="empty-search"><Sparkles size={38} />Type a search term above to inspect matching vector chunks.</div>}{results.map((result, index) => <article key={index}><div><strong>{result.fileName}</strong><span>Chunk #{result.chunkIndex ?? '—'} {result.pageNumber ? `• Page ${result.pageNumber}` : ''}</span></div><p>{result.snippet}</p><footer><span>{result.similarityScore != null ? `${Math.round(result.similarityScore * 100)}% match` : 'Semantic match'}</span>{result.documentId && <button onClick={() => onInspect(result.documentId)}>View document</button>}</footer></article>)}</div></Modal> }

function DetailsModal({ document, onClose, onChat, onDelete }) { const [chunks, setChunks] = useState([]); const [loading, setLoading] = useState(true)
  useEffect(() => { request('/chat/search/similarity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'overview summary content', documentId: document.id, topK: 10 }) }).then((data) => setChunks(data.matches || [])).catch(() => setChunks([])).finally(() => setLoading(false)) }, [document.id])
  return <Modal onClose={onClose} wide><div className="modal-head document-head"><div><div className="file-icon"><FileText /></div><div><h2>{document.filename}</h2><p>{document.id?.slice(0, 13)}… <span>•</span> <em className={statusClass(document.status)}><CheckCircle2 size={15} /> {document.status}</em></p></div></div><button onClick={onClose}><X /></button></div><div className="stats"><Stat icon={<Box />} label="File Size" value={formatSize(document.fileSize)} /><Stat icon={<Layers3 />} label="Vector Chunks" value={`${document.totalChunks || 0} Chunks`} /><Stat icon={<FileText />} label="Total Pages" value={`${document.totalPages || 0} Pages`} /><Stat icon={<Download />} label="Uploaded" value={formatDate(document.createdAt)} /></div><div className="chunk-title"><span>INDEXED VECTOR CHUNKS</span><span>{loading ? 'RETRIEVING…' : `${chunks.length} RETRIEVED CHUNKS`}</span></div><div className="chunks">{chunks.length ? chunks.map((chunk, index) => <article key={index}><strong>Chunk #{chunk.chunkIndex ?? index}</strong><p>{chunk.snippet}</p></article>) : !loading && <div className="no-chunks">No preview chunks were returned. Use Search Chunks to run a specific semantic query.</div>}</div><div className="modal-footer details-footer"><button className="delete" onClick={onDelete}><Trash2 size={19} /> Delete Document</button><div><button className="secondary" onClick={onClose}>Close</button><button className="primary" onClick={onChat}><MessageSquare size={19} /> Chat with Document</button></div></div></Modal> }
function Stat({ icon, label, value }) { return <div className="stat"><span>{icon}</span><p>{label}</p><strong>{value}</strong></div> }
function Modal({ children, onClose, wide = false }) { return <div className="backdrop" onMouseDown={onClose}><section className={`modal ${wide ? 'wide' : ''}`} onMouseDown={(event) => event.stopPropagation()}>{children}</section></div> }

export default App
