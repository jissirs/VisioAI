import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import './defectLog.css'
import Header from '../components/Header'
import { aiApi, defectsApi } from '../api/endpoints'

const DEFECT_TYPES = ['SCRATCH', 'CRACK', 'DENT', 'VOID', 'DELAMINATION', 'CONTAMINATION', 'EDGE_CHIP']
const REVIEW_STATUSES = ['PENDING', 'CONFIRMED', 'REJECTED']

function Badge({ children, variant }) {
  return <span className={`badge badge-${variant}`}>{children}</span>
}

function formatTimestamp(iso) {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('en-GB', {
    day: '2-digit', month: '2-digit', year: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

function DefectLog() {
  // Lets links elsewhere (e.g. AI Control's Defect Type Frequency chart)
  // deep-link straight into a pre-filtered view via ?type=SCRATCH
  const [searchParams] = useSearchParams()

  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState(() => {
    const t = (searchParams.get('type') || '').toUpperCase()
    return DEFECT_TYPES.includes(t) ? t : 'ALL'
  })
  const [statusFilter, setStatusFilter] = useState('ALL')

  const [rows, setRows] = useState([])
  const [totals, setTotals] = useState({ total: 0, critical: 0, pending: 0, confirmed: 0 })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [reviewingId, setReviewingId] = useState(null)

  // Human-in-the-loop correction — feeds AI Control's "Human Feedback Queue",
  // which otherwise has no way to ever receive data.
  const [correctingId, setCorrectingId] = useState(null)
  const [correctionType, setCorrectionType] = useState('')
  const [correctingSubmitting, setCorrectingSubmitting] = useState(false)
  const [correctionNotice, setCorrectionNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [list, summary] = await Promise.all([
        defectsApi.list({ q: query, type: typeFilter, status: statusFilter, perPage: 100 }),
        defectsApi.summary(),
      ])
      setRows(list.items || [])
      setTotals(summary)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [query, typeFilter, statusFilter])

  // Debounce so typing in the search box doesn't fire a request per keystroke
  useEffect(() => {
    const timer = setTimeout(load, 300)
    return () => clearTimeout(timer)
  }, [load])

  // Keep the log close to real-time — otherwise a defect logged from another
  // tab (e.g. a live camera capture) never shows up until you touch a filter.
  useEffect(() => {
    const timer = setInterval(load, 30000)
    return () => clearInterval(timer)
  }, [load])

  const handleReview = async (id, status) => {
    setReviewingId(id)
    try {
      await defectsApi.review(id, status)
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setReviewingId(null)
    }
  }

  const handleStartCorrect = r => {
    setCorrectingId(r.id)
    setCorrectionType(r.type)
  }

  const handleCancelCorrect = () => {
    setCorrectingId(null)
    setCorrectionType('')
  }

  const handleSubmitCorrect = async r => {
    setCorrectingSubmitting(true)
    try {
      await aiApi.createFeedback({ defectId: r.id, humanCorrection: correctionType })
      setCorrectingId(null)
      setCorrectionNotice(`Correction saved for ${r.boardId || `defect #${r.id}`}: ${r.type} → ${correctionType}`)
      setTimeout(() => setCorrectionNotice(''), 5000)
    } catch (err) {
      setError(err.message)
    } finally {
      setCorrectingSubmitting(false)
    }
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      const blob = await defectsApi.exportCsv({ q: query, type: typeFilter, status: statusFilter })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'defects.csv'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err.message)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <Header />
      <div className="defect-page">
        {error && <div className="defect-banner" role="alert">Failed to load data: {error}</div>}
        {correctionNotice && <div className="defect-banner success" role="status">{correctionNotice}</div>}

        <div className="defect-header">
          <div className="metrics">
            <div className="metric">
              <div className="metric-title">TOTAL DEFECTS</div>
              <div className="metric-value">{totals.total}</div>
            </div>
            <div className="metric">
              <div className="metric-title">CRITICAL</div>
              <div className="metric-value critical">{totals.critical}</div>
            </div>
            <div className="metric">
              <div className="metric-title">PENDING REVIEW</div>
              <div className="metric-value pending">{totals.pending}</div>
            </div>
            <div className="metric">
              <div className="metric-title">CONFIRMED</div>
              <div className="metric-value confirmed">{totals.confirmed}</div>
            </div>
          </div>

          <div className="controls">
            <input
              className="search"
              placeholder="Search board ID, defect type, or reviewer"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            <div className="filters">
              <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
                <option value="ALL">TYPE: ALL</option>
                {DEFECT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                <option value="ALL">STATUS: ALL</option>
                {REVIEW_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <button className="export" onClick={handleExport} disabled={exporting}>
                {exporting ? 'EXPORTING…' : 'EXPORT CSV'}
              </button>
            </div>
          </div>
        </div>

        <div className="defect-table">
          <div className="table-row table-head">
            <div className="col ts">TIMESTAMP</div>
            <div className="col board">BOARD ID</div>
            <div className="col img">IMAGE</div>
            <div className="col type">DEFECT TYPE</div>
            <div className="col severity">SEVERITY</div>
            <div className="col conf">CONFIDENCE</div>
            <div className="col status">STATUS</div>
            <div className="col confirmed">CONFIRMED BY</div>
            <div className="col actions">ACTIONS</div>
          </div>

          {loading && rows.length === 0 ? (
            <div className="table-empty">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="table-empty">No defects match these filters</div>
          ) : (
            rows.map(r => (
              <div className="table-row" key={r.id}>
                <div className="col ts">{formatTimestamp(r.createdAt)}</div>
                <div className="col board">{r.boardId || '-'}</div>
                <div className="col img">
                  {r.imageUrl
                    ? (
                      <img
                        src={r.imageUrl}
                        alt={`Defect ${r.id}`}
                        onError={e => {
                          e.target.style.display = 'none'
                          e.target.nextSibling.style.display = ''
                        }}
                      />
                    )
                    : null}
                  <span className="no-img" style={{ display: r.imageUrl ? 'none' : '' }}>—</span>
                </div>
                <div className="col type"><Badge variant={r.type?.toLowerCase()}>{r.type}</Badge></div>
                <div className="col severity">{r.severity}</div>
                <div className="col conf">
                  <div className="conf-bar"><div className="conf-fill" style={{ width: `${r.confidence}%` }} /></div>
                  <div className="conf-num">{r.confidence}%</div>
                </div>
                <div className="col status"><Badge variant={r.status.toLowerCase()}>{r.status}</Badge></div>
                <div className="col confirmed">{r.confirmedBy || '-'}</div>
                <div className="col actions">
                  {correctingId === r.id ? (
                    <div className="correct-editor">
                      <select value={correctionType} onChange={e => setCorrectionType(e.target.value)}>
                        {DEFECT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                      </select>
                      <button
                        className="review confirm"
                        disabled={correctingSubmitting || correctionType === r.type}
                        onClick={() => handleSubmitCorrect(r)}
                      >
                        {correctingSubmitting ? 'SAVING…' : 'SAVE'}
                      </button>
                      <button className="review" disabled={correctingSubmitting} onClick={handleCancelCorrect}>
                        CANCEL
                      </button>
                    </div>
                  ) : (
                    <>
                      {r.status === 'PENDING' ? (
                        <div className="review-actions">
                          <button
                            className="review confirm"
                            disabled={reviewingId === r.id}
                            onClick={() => handleReview(r.id, 'CONFIRMED')}
                          >
                            CONFIRM
                          </button>
                          <button
                            className="review reject"
                            disabled={reviewingId === r.id}
                            onClick={() => handleReview(r.id, 'REJECTED')}
                          >
                            REJECT
                          </button>
                        </div>
                      ) : (
                        <button
                          className="review"
                          disabled={reviewingId === r.id}
                          onClick={() => handleReview(r.id, 'PENDING')}
                        >
                          REOPEN
                        </button>
                      )}
                      <button className="review correct" onClick={() => handleStartCorrect(r)}>
                        CORRECT AI
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

export default DefectLog
