const express = require('express');
const router = express.Router();
const Contract = require('../models/Contract');
const ChangeRecord = require('../models/ChangeRecord');
const PaymentPlan = require('../models/PaymentPlan');

const validateContractStatusChange = async (contractId, targetStatus) => {
  const contract = await Contract.findById(contractId);
  if (!contract) {
    return { found: false, canChange: false, blockedReasons: [], currentStatus: null, targetStatus };
  }

  const blockedReasons = [];

  if (targetStatus !== contract.status) {
    const unpaidPlans = await PaymentPlan.find({
      contractId,
      status: { $in: ['待付款', '已逾期'] }
    });

    if (unpaidPlans.length > 0) {
      const unpaidDetails = unpaidPlans.map(p =>
        `${p.nodeName}（¥${p.amount.toLocaleString()}，${p.status === '已逾期' ? '已逾期' : '待付款'}）`
      );
      blockedReasons.push({
        type: 'unpaid',
        message: `存在 ${unpaidPlans.length} 个未付款节点`,
        details: unpaidDetails
      });
    }

    const pendingChanges = await ChangeRecord.find({
      contractId,
      approvalStatus: '待审批'
    });

    if (pendingChanges.length > 0) {
      const changeDetails = pendingChanges.map(c =>
        `${c.changeType}（版本 ${c.version}，${c.changedBy} 提交）`
      );
      blockedReasons.push({
        type: 'pendingApproval',
        message: `存在 ${pendingChanges.length} 个待审批变更`,
        details: changeDetails
      });
    }
  }

  return {
    found: true,
    canChange: blockedReasons.length === 0,
    blockedReasons,
    currentStatus: contract.status,
    targetStatus
  };
};

// 获取合同列表（支持筛选排序）
router.get('/', async (req, res) => {
  try {
    const { type, status, minAmount, maxAmount, expiryStart, expiryEnd, sortBy, order, keyword } = req.query;
    const filter = {};

    if (type) filter.type = type;
    if (status) filter.status = status;
    if (minAmount || maxAmount) {
      filter.amount = {};
      if (minAmount) filter.amount.$gte = Number(minAmount);
      if (maxAmount) filter.amount.$lte = Number(maxAmount);
    }
    if (expiryStart || expiryEnd) {
      filter.expiryDate = {};
      if (expiryStart) filter.expiryDate.$gte = new Date(expiryStart);
      if (expiryEnd) filter.expiryDate.$lte = new Date(expiryEnd);
    }
    if (keyword) {
      filter.$or = [
        { name: { $regex: keyword, $options: 'i' } },
        { contractNo: { $regex: keyword, $options: 'i' } },
        { 'partyA.name': { $regex: keyword, $options: 'i' } },
        { 'partyB.name': { $regex: keyword, $options: 'i' } }
      ];
    }

    const sort = {};
    if (sortBy) sort[sortBy] = order === 'desc' ? -1 : 1;
    else sort.createdAt = -1;

    const contracts = await Contract.find(filter).sort(sort);
    res.json({ success: true, data: contracts });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 获取单个合同
router.get('/:id', async (req, res) => {
  try {
    const contract = await Contract.findById(req.params.id);
    if (!contract) return res.status(404).json({ success: false, message: '合同不存在' });
    res.json({ success: true, data: contract });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 创建合同
router.post('/', async (req, res) => {
  try {
    const contract = new Contract(req.body);
    await contract.save();
    res.status(201).json({ success: true, data: contract });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// 更新合同
router.put('/:id', async (req, res) => {
  try {
    const contract = await Contract.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!contract) return res.status(404).json({ success: false, message: '合同不存在' });
    res.json({ success: true, data: contract });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// 删除合同
router.delete('/:id', async (req, res) => {
  try {
    await Contract.findByIdAndDelete(req.params.id);
    await require('../models/PaymentPlan').deleteMany({ contractId: req.params.id });
    await ChangeRecord.deleteMany({ contractId: req.params.id });
    res.json({ success: true, message: '合同已删除' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 批量导入
router.post('/import', async (req, res) => {
  try {
    const { contracts } = req.body;
    const result = await Contract.insertMany(contracts, { ordered: false });
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// 校验合同状态变更
router.post('/:id/validate-status', async (req, res) => {
  try {
    const { id } = req.params;
    const { targetStatus } = req.body;

    const result = await validateContractStatusChange(id, targetStatus);

    if (!result.found) {
      return res.status(404).json({ success: false, message: '合同不存在' });
    }

    res.json({
      success: true,
      data: {
        canChange: result.canChange,
        blockedReasons: result.blockedReasons,
        currentStatus: result.currentStatus,
        targetStatus: result.targetStatus
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 更新合同状态
router.put('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const validStatuses = ['执行中', '已到期', '已终止', '已归档'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: '无效的合同状态' });
    }

    const validation = await validateContractStatusChange(id, status);

    if (!validation.found) {
      return res.status(404).json({ success: false, message: '合同不存在' });
    }

    if (!validation.canChange) {
      return res.status(400).json({
        success: false,
        message: '合同状态变更被阻止',
        data: {
          blockedReasons: validation.blockedReasons,
          currentStatus: validation.currentStatus,
          targetStatus: validation.targetStatus
        }
      });
    }

    const contract = await Contract.findByIdAndUpdate(
      id,
      { status },
      { new: true }
    );

    if (!contract) {
      return res.status(404).json({ success: false, message: '合同不存在' });
    }

    res.json({ success: true, data: contract });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

module.exports = router;
