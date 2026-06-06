import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Eye, AlertTriangle, CheckCircle2, Clock, Archive, XCircle, AlertCircle } from 'lucide-react'
import { useContracts } from '../context/ContractContext'
import ProgressBar from '../components/ProgressBar'
import moment from 'moment'

const STATUS_COLUMNS = [
  { key: '执行中', label: '执行中', icon: Clock, color: 'primary', headerClass: 'bg-primary-50 border-primary-200', badgeClass: 'bg-primary-100 text-primary-700' },
  { key: '已到期', label: '已到期', icon: AlertCircle, color: 'danger', headerClass: 'bg-danger-50 border-danger-200', badgeClass: 'bg-danger-100 text-danger-700' },
  { key: '已终止', label: '已终止', icon: XCircle, color: 'gray', headerClass: 'bg-gray-50 border-gray-200', badgeClass: 'bg-gray-100 text-gray-600' },
  { key: '已归档', label: '已归档', icon: Archive, color: 'success', headerClass: 'bg-success-50 border-success-200', badgeClass: 'bg-success-100 text-success-700' },
]

export default function ContractKanban() {
  const { contracts, loading, validateContractStatus, updateContractStatus, fetchContracts } = useContracts()
  const [draggedContract, setDraggedContract] = useState(null)
  const [dragOverColumn, setDragOverColumn] = useState(null)
  const [blockedModal, setBlockedModal] = useState(null)
  const [processingId, setProcessingId] = useState(null)

  const getStatusStyle = (status) => {
    const col = STATUS_COLUMNS.find(c => c.key === status)
    return col?.badgeClass || 'bg-gray-100 text-gray-600'
  }

  const getExpiryAlert = (expiryDate, status) => {
    if (status !== '执行中') return null
    const days = moment(expiryDate).diff(moment(), 'days')
    if (days < 0) return { level: 'red', text: '已过期' }
    if (days <= 7) return { level: 'red', text: `${days}天后到期` }
    if (days <= 30) return { level: 'yellow', text: `${days}天后到期` }
    return null
  }

  const handleDragStart = (e, contract) => {
    setDraggedContract(contract)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', contract._id)
  }

  const handleDragEnd = () => {
    setDraggedContract(null)
    setDragOverColumn(null)
  }

  const handleDragOver = (e, statusKey) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dragOverColumn !== statusKey) {
      setDragOverColumn(statusKey)
    }
  }

  const handleDragLeave = () => {
    setDragOverColumn(null)
  }

  const handleDrop = async (e, targetStatus) => {
    e.preventDefault()
    setDragOverColumn(null)

    if (!draggedContract || draggedContract.status === targetStatus) {
      setDraggedContract(null)
      return
    }

    const contractId = draggedContract._id
    setProcessingId(contractId)

    try {
      const validation = await validateContractStatus(contractId, targetStatus)

      if (!validation.data.canChange) {
        setBlockedModal({
          contract: draggedContract,
          targetStatus,
          reasons: validation.data.blockedReasons
        })
      } else {
        await updateContractStatus(contractId, targetStatus)
      }
    } catch (err) {
      console.error(err)
      alert('状态变更失败，请重试')
    } finally {
      setDraggedContract(null)
      setProcessingId(null)
    }
  }

  const getContractsByStatus = (status) => {
    return contracts.filter(c => c.status === status)
  }

  const renderCard = (contract) => {
    const alert = getExpiryAlert(contract.expiryDate, contract.status)
    const isDragging = draggedContract?._id === contract._id
    const isProcessing = processingId === contract._id

    return (
      <div
        key={contract._id}
        draggable
        onDragStart={(e) => handleDragStart(e, contract)}
        onDragEnd={handleDragEnd}
        className={`card p-4 cursor-grab active:cursor-grabbing transition-all duration-200 ${
          isDragging ? 'opacity-50 scale-95 shadow-lg rotate-1' : 'hover:shadow-md hover:-translate-y-0.5'
        } ${isProcessing ? 'animate-pulse opacity-60' : ''}`}
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <Link to={`/contracts/${contract._id}`} className="font-semibold text-gray-900 hover:text-primary-600 text-sm line-clamp-2 flex-1 min-w-0">
              {contract.name}
            </Link>
            <Link to={`/contracts/${contract._id}`} className="p-1 text-gray-400 hover:text-primary-600 rounded hover:bg-gray-50 flex-shrink-0">
              <Eye size={14} />
            </Link>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`text-xs px-2 py-0.5 rounded-full ${getStatusStyle(contract.status)}`}>
              {contract.status}
            </span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
              {contract.type}
            </span>
            {alert && (
              <span className={`text-xs px-2 py-0.5 rounded-full flex items-center gap-1 ${alert.level === 'red' ? 'bg-danger-100 text-danger-700' : 'bg-warning-100 text-warning-700'}`}>
                <AlertTriangle size={10} />
                {alert.text}
              </span>
            )}
          </div>

          <div className="text-xs text-gray-500 space-y-1">
            <div className="flex justify-between">
              <span>编号</span>
              <span className="font-medium text-gray-700 truncate ml-2 max-w-[120px]">{contract.contractNo}</span>
            </div>
            <div className="flex justify-between">
              <span>金额</span>
              <span className="font-semibold text-gray-800">¥{contract.amount.toLocaleString()}</span>
            </div>
          </div>

          <div>
            <ProgressBar percent={contract.executionPercent || 0} size="sm" showLabel={true} />
          </div>
        </div>
      </div>
    )
  }

  const renderColumn = (column) => {
    const columnContracts = getContractsByStatus(column.key)
    const isDropTarget = dragOverColumn === column.key && draggedContract && draggedContract.status !== column.key
    const Icon = column.icon

    return (
      <div
        key={column.key}
        className="flex-1 min-w-[280px] max-w-[320px] flex flex-col rounded-xl overflow-hidden"
        onDragOver={(e) => handleDragOver(e, column.key)}
        onDragLeave={handleDragLeave}
        onDrop={(e) => handleDrop(e, column.key)}
      >
        <div className={`px-4 py-3 border-b ${column.headerClass}`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Icon size={18} className={column.badgeClass.replace('bg-', 'text-').split(' ')[1]} />
              <h3 className="font-semibold text-gray-800">{column.label}</h3>
            </div>
            <span className={`text-sm font-medium px-2 py-0.5 rounded-full ${column.badgeClass}`}>
              {columnContracts.length}
            </span>
          </div>
        </div>

        <div className={`flex-1 p-3 space-y-3 min-h-[400px] transition-colors duration-200 ${
          isDropTarget ? 'bg-primary-50 border-2 border-dashed border-primary-300' : 'bg-gray-50'
        }`}>
          {columnContracts.length === 0 ? (
            <div className="text-center py-12 text-gray-400 text-sm">
              {isDropTarget ? '拖拽合同到此处' : '暂无合同'}
            </div>
          ) : (
            columnContracts.map(contract => renderCard(contract))
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 h-full flex flex-col">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">合同看板</h1>
          <p className="text-sm text-gray-500 mt-1">拖拽合同卡片可变更状态，系统将自动校验相关条件</p>
        </div>
        <button onClick={() => fetchContracts()} className="btn-secondary">
          刷新数据
        </button>
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-400">加载中...</div>
      ) : (
        <div className="flex gap-4 overflow-x-auto pb-4 flex-1">
          {STATUS_COLUMNS.map(column => renderColumn(column))}
        </div>
      )}

      {blockedModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setBlockedModal(null)}>
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-danger-100 flex items-center justify-center">
                <AlertCircle size={20} className="text-danger-600" />
              </div>
              <div>
                <h3 className="font-semibold text-gray-900">状态变更被阻止</h3>
                <p className="text-sm text-gray-500">存在以下问题，请先处理</p>
              </div>
            </div>

            <div className="mb-4 p-3 bg-gray-50 rounded-lg">
              <div className="text-sm">
                <span className="text-gray-500">合同：</span>
                <span className="font-medium text-gray-800">{blockedModal.contract.name}</span>
              </div>
              <div className="text-sm mt-1">
                <span className="text-gray-500">目标状态：</span>
                <span className={`font-medium px-2 py-0.5 rounded-full ${getStatusStyle(blockedModal.targetStatus)}`}>
                  {blockedModal.targetStatus}
                </span>
              </div>
            </div>

            <div className="space-y-3 mb-6">
              {blockedModal.reasons.map((reason, idx) => (
                <div key={idx} className="border border-gray-200 rounded-lg p-3">
                  <div className="flex items-center gap-2 mb-2">
                    {reason.type === 'unpaid' ? (
                      <AlertTriangle size={16} className="text-warning-500" />
                    ) : (
                      <Clock size={16} className="text-primary-500" />
                    )}
                    <span className="font-medium text-gray-800">{reason.message}</span>
                  </div>
                  <ul className="ml-6 space-y-1">
                    {reason.details.map((detail, i) => (
                      <li key={i} className="text-sm text-gray-600 flex items-start gap-1.5">
                        <span className="text-gray-400 mt-0.5">•</span>
                        <span>{detail}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="flex gap-3 justify-end">
              <button onClick={() => setBlockedModal(null)} className="btn-primary">
                <CheckCircle2 size={16} />
                我知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
