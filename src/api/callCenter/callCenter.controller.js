/**
 * Call Center API - Read-only owners/properties; Phase 2: leads, call logs, tasks, import, claim.
 * Call_Center_Agent, Admin, Super_Admin only.
 */
import PropertyOwner from "../../models/PropertyOwner.js";
import Property from "../../models/Property.js";
import Lead from "../../models/Lead.js";
import LeadImport from "../../models/LeadImport.js";
import CallLog from "../../models/CallLog.js";
import Task from "../../models/Task.js";

// Fields allowed for Call Center (summary + phase/status only; no password, bank, documents)
const OWNER_SELECT = "fullName email phone status createdAt";
const PROPERTY_SELECT = "title address city country status shortId owner updatedAt createdAt";

/**
 * GET /api/call-center/owners
 * List property owners (summary only). Read-only.
 */
export const getOwners = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = {};
    if (status) filter.status = status;

    const owners = await PropertyOwner.find(filter)
      .select(OWNER_SELECT)
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      message: "Property owners retrieved successfully",
      count: owners.length,
      owners,
    });
  } catch (error) {
    console.error("Error fetching owners (call center):", error);
    res.status(500).json({
      message: "Failed to fetch property owners",
      error: error.message,
    });
  }
};

/**
 * GET /api/call-center/owners/search?query=
 * Search property owners by name, email, or phone for convert dialog.
 */
export const searchOwners = async (req, res) => {
  try {
    const query = (req.query.query || "").trim();
    if (!query || query.length < 2) {
      return res.status(200).json({ message: "Owners search", owners: [] });
    }
    const term = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const owners = await PropertyOwner.find({
      $or: [
        { fullName: term },
        { email: term },
        { phone: term },
      ],
    })
      .select("fullName email phone")
      .sort({ fullName: 1 })
      .limit(20)
      .lean();
    res.status(200).json({ message: "Owners search", owners });
  } catch (error) {
    console.error("Error searching owners:", error);
    res.status(500).json({ message: "Failed to search owners", error: error.message });
  }
};

/**
 * GET /api/call-center/owners/:id
 * Get one property owner by id (summary only). Read-only.
 */
export const getOwnerById = async (req, res) => {
  try {
    const { id } = req.params;
    const owner = await PropertyOwner.findById(id).select(OWNER_SELECT).lean();

    if (!owner) {
      return res.status(404).json({ message: "Property owner not found" });
    }

    res.status(200).json({
      message: "Property owner retrieved successfully",
      owner,
    });
  } catch (error) {
    console.error("Error fetching owner (call center):", error);
    res.status(500).json({
      message: "Failed to fetch property owner",
      error: error.message,
    });
  }
};

/**
 * GET /api/call-center/properties
 * List properties (summary + status/phase only). Read-only.
 */
export const getProperties = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = {};
    if (status) filter.status = status;

    const properties = await Property.find(filter)
      .select(PROPERTY_SELECT)
      .populate("owner", "fullName email phone")
      .sort({ updatedAt: -1 })
      .lean();

    res.status(200).json({
      message: "Properties retrieved successfully",
      count: properties.length,
      properties,
    });
  } catch (error) {
    console.error("Error fetching properties (call center):", error);
    res.status(500).json({
      message: "Failed to fetch properties",
      error: error.message,
    });
  }
};

/**
 * GET /api/call-center/properties/:id
 * Get one property by id (summary + status only). Read-only.
 */
export const getPropertyById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !/^[0-9a-fA-F]{24}$/.test(id)) {
      return res.status(400).json({ message: "Invalid property ID format" });
    }

    const property = await Property.findById(id)
      .select(PROPERTY_SELECT)
      .populate("owner", "fullName email phone")
      .lean();

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    res.status(200).json({
      message: "Property retrieved successfully",
      property,
    });
  } catch (error) {
    console.error("Error fetching property (call center):", error);
    res.status(500).json({
      message: "Failed to fetch property",
      error: error.message,
    });
  }
};

// ========== LEADS (Phase 2) ==========

/**
 * GET /api/call-center/leads
 * List leads. Call_Center_Agent sees own + unassigned by default; Admin/Super_Admin see all.
 * Filters: status, assignedTo, search, dateFrom, dateTo (createdAt), page, limit.
 * Query: mine=true (assigned to me), unassigned=true (assignedTo null), excludeConverted=true (status != CONVERTED).
 */
export const getLeads = async (req, res) => {
  try {
    const { status, assignedTo, search, dateFrom, dateTo, page = 1, limit = 50, mine, unassigned, excludeConverted } = req.query;
    const isAgent = req.user?.role === "Call_Center_Agent";
    const andParts = [];
    const rest = {};
    if (excludeConverted === "true" || excludeConverted === true) {
      rest.status = { $ne: "CONVERTED" };
    } else if (status) {
      rest.status = status;
    }
    if (mine === "true" || mine === true) {
      rest.assignedTo = req.user.id;
    } else if (unassigned === "true" || unassigned === true) {
      rest.assignedTo = null;
    } else if (req.query.assignedTo !== undefined) {
      rest.assignedTo = assignedTo === "unassigned" ? null : assignedTo;
    } else if (isAgent) {
      andParts.push({ $or: [{ assignedTo: req.user.id }, { assignedTo: null }] });
    }
    if (dateFrom || dateTo) {
      rest.createdAt = {};
      if (dateFrom) rest.createdAt.$gte = new Date(dateFrom);
      if (dateTo) rest.createdAt.$lte = new Date(dateTo);
    }
    if (search && search.trim()) {
      const term = search.trim();
      andParts.push({
        $or: [
          { name: new RegExp(term, "i") },
          { email: new RegExp(term, "i") },
          { phone: new RegExp(term, "i") },
        ],
      });
    }
    const filter = andParts.length ? { $and: [...andParts, rest] } : rest;

    const skip = Math.max(0, (Number(page) - 1) * Number(limit));
    const leads = await Lead.find(filter)
      .populate("assignedTo", "fullName email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Math.min(Number(limit), 100))
      .lean();
    const total = await Lead.countDocuments(filter);

    res.status(200).json({
      message: "Leads retrieved successfully",
      leads,
      total,
      page: Number(page),
      limit: Number(limit),
    });
  } catch (error) {
    console.error("Error fetching leads:", error);
    res.status(500).json({ message: "Failed to fetch leads", error: error.message });
  }
};

/**
 * GET /api/call-center/leads/:id
 */
export const getLeadById = async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id)
      .populate("assignedTo", "fullName email")
      .populate("convertedToOwner", "fullName email phone")
      .lean();
    if (!lead) return res.status(404).json({ message: "Lead not found" });
    res.status(200).json({ message: "Lead retrieved successfully", lead });
  } catch (error) {
    console.error("Error fetching lead:", error);
    res.status(500).json({ message: "Failed to fetch lead", error: error.message });
  }
};

/**
 * POST /api/call-center/leads
 * Body: { name, email, phone, source?, notes?, status? }
 * Only Super_Admin and Admin can create leads. Call center cannot add leads.
 */
export const createLead = async (req, res) => {
  try {
    const role = req.user?.role;
    if (role === "Call_Center_Agent") {
      return res.status(403).json({ message: "Only Super Admin can add leads. Leads are imported via Excel." });
    }
    const { name, email, phone, source, notes, status } = req.body;
    if (!name || !email || !phone) {
      return res.status(400).json({ message: "name, email, and phone are required" });
    }
    const existing = await Lead.findOne({
      $or: [{ email: email.toLowerCase().trim() }, { phone: (phone || "").toString().trim() }],
    });
    if (existing) {
      return res.status(400).json({ message: "A lead with this email or phone already exists" });
    }
    const lead = await Lead.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: (phone || "").toString().trim(),
      source: source || undefined,
      notes: notes || undefined,
      status: status || "NEW",
    });
    const populated = await Lead.findById(lead._id).populate("assignedTo", "fullName email").lean();
    res.status(201).json({ message: "Lead created successfully", lead: populated });
  } catch (error) {
    console.error("Error creating lead:", error);
    res.status(500).json({ message: "Failed to create lead", error: error.message });
  }
};

/**
 * PATCH /api/call-center/leads/:id
 * Body: any of { name, email, phone, source, notes, status, assignedTo, nextFollowUpAt }
 * Call_Center_Agent can only update if they are the assignee; Admin/Super_Admin can always update.
 */
export const updateLead = async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id);
    if (!lead) return res.status(404).json({ message: "Lead not found" });
    const isAgent = req.user?.role === "Call_Center_Agent";
    if (isAgent && lead.assignedTo && String(lead.assignedTo) !== String(req.user?.id)) {
      return res.status(403).json({ message: "You don't have permission to modify this lead. It is assigned to another agent." });
    }
    const { name, email, phone, source, notes, status, assignedTo, nextFollowUpAt } = req.body;
    const isAdmin = req.user?.role === "Admin" || req.user?.role === "Super_Admin" || req.user?.role === "Super Admin";
    if (!isAgent || isAdmin) {
      if (name !== undefined) lead.name = name.trim();
      if (email !== undefined) lead.email = email.toLowerCase().trim();
      if (phone !== undefined) lead.phone = (phone || "").toString().trim();
      if (source !== undefined) lead.source = source;
    }
    if (notes !== undefined) lead.notes = notes;
    if (status !== undefined) lead.status = status;
    if (assignedTo !== undefined && isAdmin) lead.assignedTo = assignedTo || null;
    if (nextFollowUpAt !== undefined) lead.nextFollowUpAt = nextFollowUpAt ? new Date(nextFollowUpAt) : null;
    await lead.save();
    const populated = await Lead.findById(lead._id)
      .populate("assignedTo", "fullName email")
      .populate("convertedToOwner", "fullName email phone")
      .lean();
    res.status(200).json({ message: "Lead updated successfully", lead: populated });
  } catch (error) {
    console.error("Error updating lead:", error);
    res.status(500).json({ message: "Failed to update lead", error: error.message });
  }
};

/**
 * POST /api/call-center/leads/:id/claim
 * Assign lead to the current user. Only unassigned leads can be claimed.
 */
export const claimLead = async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id);
    if (!lead) return res.status(404).json({ message: "Lead not found" });
    if (lead.assignedTo) {
      return res.status(409).json({ message: "Lead already assigned" });
    }
    lead.assignedTo = req.user.id;
    await lead.save();
    const populated = await Lead.findById(lead._id).populate("assignedTo", "fullName email").lean();
    res.status(200).json({ message: "Lead claimed successfully", lead: populated });
  } catch (error) {
    console.error("Error claiming lead:", error);
    res.status(500).json({ message: "Failed to claim lead", error: error.message });
  }
};

/**
 * POST /api/call-center/leads/:id/convert
 * Link lead to an existing PropertyOwner and set status to CONVERTED.
 * Body: { propertyOwnerId: "..." }
 * Only assignee or Admin/Super_Admin may convert.
 */
export const convertLeadToOwner = async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id);
    if (!lead) return res.status(404).json({ message: "Lead not found" });
    if (lead.status === "CONVERTED") {
      return res.status(400).json({ message: "Lead is already converted" });
    }
    const isAgent = req.user?.role === "Call_Center_Agent";
    if (isAgent && (!lead.assignedTo || lead.assignedTo.toString() !== req.user.id)) {
      return res.status(403).json({ message: "You don't have permission to convert this lead. It is assigned to another agent." });
    }
    const { propertyOwnerId } = req.body;
    if (!propertyOwnerId) {
      return res.status(400).json({ message: "propertyOwnerId is required" });
    }
    const owner = await PropertyOwner.findById(propertyOwnerId).select("_id fullName email phone").lean();
    if (!owner) {
      return res.status(404).json({ message: "Property owner not found" });
    }
    lead.convertedToOwner = owner._id;
    lead.convertedAt = new Date();
    lead.status = "CONVERTED";
    await lead.save();
    const populated = await Lead.findById(lead._id)
      .populate("assignedTo", "fullName email")
      .populate("convertedToOwner", "fullName email phone")
      .lean();
    res.status(200).json({
      message: "Lead converted successfully",
      lead: populated,
    });
  } catch (error) {
    console.error("Error converting lead:", error);
    res.status(500).json({ message: "Failed to convert lead", error: error.message });
  }
};

/**
 * POST /api/call-center/leads/:id/calls
 * Log a call for a lead: create call log, update lead (lastContactedAt, nextFollowUpAt, status), optionally create follow-up task.
 * Body: { channel, outcome?, notes?, next_follow_up_at?, new_status }
 * Only assignee or Admin/Super_Admin may log calls for this lead.
 */
export const logLeadCall = async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id);
    if (!lead) return res.status(404).json({ message: "Lead not found" });
    const isAgent = req.user?.role === "Call_Center_Agent";
    if (isAgent && (!lead.assignedTo || lead.assignedTo.toString() !== req.user.id)) {
      return res.status(403).json({ message: "You don't have permission to log calls for this lead. It is assigned to another agent." });
    }
    const { channel, outcome, notes, next_follow_up_at, new_status } = req.body;
    if (!channel || !new_status) {
      return res.status(400).json({ message: "channel and new_status are required" });
    }
    const validChannels = ["CALL", "WHATSAPP", "EMAIL"];
    if (!validChannels.includes(channel)) {
      return res.status(400).json({ message: "Invalid channel" });
    }
    const validStatuses = ["NEW", "FOLLOW_UP", "IN_PROGRESS", "CONTACTED", "QUALIFIED", "CALLBACK_SCHEDULED", "NO_ANSWER", "WRONG_NUMBER", "NOT_INTERESTED", "CONVERTED"];
    if (!validStatuses.includes(new_status)) {
      return res.status(400).json({ message: "Invalid new_status" });
    }

    const now = new Date();
    const nextFollowUpDate = next_follow_up_at ? new Date(next_follow_up_at) : null;

    const callLog = await CallLog.create({
      entityType: "LEAD",
      entityId: lead._id,
      agent: req.user.id,
      channel,
      outcome: outcome || undefined,
      notes: notes || undefined,
      nextFollowUpAt: nextFollowUpDate,
    });

    lead.lastContactedAt = now;
    lead.nextFollowUpAt = nextFollowUpDate;
    lead.status = new_status;
    await lead.save();

    let task = null;
    if (nextFollowUpDate) {
      task = await Task.create({
        entityType: "LEAD",
        entityId: lead._id,
        type: "CALLBACK",
        assignedTo: req.user.id,
        dueDate: nextFollowUpDate,
        title: `Follow up: ${lead.name}`,
        status: "OPEN",
      });
    }

    const populatedLog = await CallLog.findById(callLog._id).populate("agent", "fullName email").lean();
    const populatedLead = await Lead.findById(lead._id).populate("assignedTo", "fullName email").lean();
    res.status(201).json({
      message: "Call logged successfully",
      callLog: populatedLog,
      lead: populatedLead,
      taskCreated: !!task,
      task: task ? await Task.findById(task._id).populate("assignedTo", "fullName email").lean() : undefined,
    });
  } catch (error) {
    console.error("Error logging lead call:", error);
    res.status(500).json({ message: "Failed to log call", error: error.message });
  }
};

/**
 * GET /api/call-center/leads/:id/calls
 * Return call logs for a single lead.
 */
export const getLeadCallsByLeadId = async (req, res) => {
  try {
    const lead = await Lead.findById(req.params.id).select("_id name").lean();
    if (!lead) return res.status(404).json({ message: "Lead not found" });
    const callLogs = await CallLog.find({ entityType: "LEAD", entityId: lead._id })
      .populate("agent", "fullName email")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.status(200).json({ message: "Lead calls retrieved", callLogs });
  } catch (error) {
    console.error("Error fetching lead calls:", error);
    res.status(500).json({ message: "Failed to fetch lead calls", error: error.message });
  }
};

/**
 * GET /api/call-center/leads/calls
 * Lead-only call history with filters. Query: search, channel, outcome, agentId, from, to, page, limit.
 */
export const getLeadCallHistory = async (req, res) => {
  try {
    const { search, channel, outcome, agentId, from, to, page = 1, limit = 50 } = req.query;
    const filter = { entityType: "LEAD" };
    if (channel) filter.channel = channel;
    if (outcome) filter.outcome = outcome;
    if (agentId) filter.agent = agentId;
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(from);
      if (to) filter.createdAt.$lte = new Date(to);
    }

    let callLogs = await CallLog.find(filter)
      .populate("agent", "fullName email")
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    if (search && search.trim()) {
      const term = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const leadIds = await Lead.find({
        $or: [{ name: term }, { email: term }, { phone: term }],
      })
        .distinct("_id")
        .lean();
      callLogs = callLogs.filter((log) => leadIds.some((id) => id.toString() === log.entityId?.toString()));
    }

    const total = callLogs.length;
    const skip = Math.max(0, (Number(page) - 1) * Number(limit));
    const paginated = callLogs.slice(skip, skip + Math.min(Number(limit), 100));

    const leadIds = [...new Set(paginated.map((l) => l.entityId?.toString()).filter(Boolean))];
    const leads = await Lead.find({ _id: { $in: leadIds } }).select("_id name email phone").lean();
    const leadMap = Object.fromEntries(leads.map((l) => [l._id.toString(), l]));

    const result = paginated.map((log) => ({
      ...log,
      lead: leadMap[log.entityId?.toString()] || { _id: log.entityId, name: "—", email: "", phone: "" },
    }));

    res.status(200).json({
      message: "Lead call history retrieved",
      callLogs: result,
      total,
      page: Number(page),
      limit: Number(limit),
    });
  } catch (error) {
    console.error("Error fetching lead call history:", error);
    res.status(500).json({ message: "Failed to fetch lead call history", error: error.message });
  }
};

/**
 * POST /api/call-center/leads/import
 * Body: { leads: [ { name, email, phone, source? } ] }
 * Only Super_Admin and Admin. Call center cannot import leads.
 */
export const importLeads = async (req, res) => {
  try {
    if (req.user?.role === "Call_Center_Agent") {
      return res.status(403).json({ message: "Only Super Admin can import leads. Use the Super Admin Call Center page." });
    }
    const { leads: rows } = req.body;
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ message: "Body must include 'leads' array with at least one item" });
    }

    const importDoc = await LeadImport.create({
      importedBy: req.user.id,
      fileName: req.body.fileName || "manual-import",
      rowCount: rows.length,
      status: "PENDING",
    });

    let successCount = 0;
    let duplicateCount = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const name = (row.name || "").toString().trim();
      const email = (row.email || "").toString().toLowerCase().trim();
      const phone = (row.phone != null ? row.phone : "").toString().trim();
      const source = (row.source || "").toString().trim() || undefined;

      if (!name || !email || !phone) {
        errors.push({ row: i + 1, message: "Missing name, email, or phone" });
        continue;
      }

      const existingLead = await Lead.findOne({ $or: [{ email }, { phone }] });
      const existingOwner = await PropertyOwner.findOne({ $or: [{ email }, { phone }] }).select("_id").lean();
      if (existingLead || existingOwner) {
        duplicateCount++;
        continue;
      }

      try {
        await Lead.create({ name, email, phone, source, status: "NEW" });
        successCount++;
      } catch (err) {
        errors.push({ row: i + 1, message: err.message || "Failed to create lead" });
      }
    }

    const errorCount = errors.length;
    importDoc.successCount = successCount;
    importDoc.duplicateCount = duplicateCount;
    importDoc.errorCount = errorCount;
    importDoc.errors = errors;
    importDoc.status = errorCount === rows.length ? "FAILED" : "COMPLETED";
    await importDoc.save();

    res.status(200).json({
      message: "Import completed",
      import: {
        _id: importDoc._id,
        rowCount: importDoc.rowCount,
        successCount: importDoc.successCount,
        duplicateCount: importDoc.duplicateCount,
        errorCount: importDoc.errorCount,
        status: importDoc.status,
        errors: importDoc.errors,
      },
    });
  } catch (error) {
    console.error("Error importing leads:", error);
    res.status(500).json({ message: "Failed to import leads", error: error.message });
  }
};

/**
 * GET /api/call-center/leads/imports
 * List lead imports. Super_Admin/Admin see all; Call_Center_Agent cannot create/import so typically not used.
 */
export const getLeadImports = async (req, res) => {
  try {
    const isAdmin = req.user.role === "Admin" || req.user.role === "Super_Admin" || req.user.role === "Super Admin";
    const filter = isAdmin ? {} : { importedBy: req.user.id };
    const imports = await LeadImport.find(filter)
      .populate("importedBy", "fullName email")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.status(200).json({ message: "Lead imports retrieved successfully", imports });
  } catch (error) {
    console.error("Error fetching lead imports:", error);
    res.status(500).json({ message: "Failed to fetch lead imports", error: error.message });
  }
};

/**
 * POST /api/call-center/leads/import-excel
 * Super Admin only. Upload Excel (.xlsx, .xls) or CSV. Columns: name, email, phone, source (optional).
 */
export const importLeadsExcel = async (req, res) => {
  try {
    if (req.user?.role !== "Super_Admin" && req.user?.role !== "Super Admin" && req.user?.role !== "Admin") {
      return res.status(403).json({ message: "Only Super Admin can import leads via Excel." });
    }
    const file = req.file || (req.files && req.files.file && req.files.file[0]) || (req.files && req.files[0]);
    const buffer = file?.buffer ?? file?.data;
    const fileName = file?.originalname || file?.name || "upload";
    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ message: "No file uploaded. Send a file in field 'file'." });
    }

    let rows = [];
    const lower = (fileName || "").toLowerCase();
    if (lower.endsWith(".csv")) {
      const text = buffer.toString("utf8").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      const lines = text.split("\n").filter((l) => l.trim());
      const header = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/\s/g, ""));
      const nameIdx = header.findIndex((h) => h === "name" || h === "fullname");
      const emailIdx = header.findIndex((h) => h === "email");
      const phoneIdx = header.findIndex((h) => h === "phone" || h === "mobile" || h === "tel");
      const sourceIdx = header.findIndex((h) => h === "source");
      for (let i = 1; i < lines.length; i++) {
        const cells = lines[i].split(",").map((c) => c.trim());
        rows.push({
          name: (nameIdx >= 0 ? cells[nameIdx] : cells[0]) || "",
          email: (emailIdx >= 0 ? cells[emailIdx] : cells[1]) || "",
          phone: (phoneIdx >= 0 ? cells[phoneIdx] : cells[2]) || "",
          source: sourceIdx >= 0 ? cells[sourceIdx] : "",
        });
      }
    } else {
      let XLSX;
      try {
        XLSX = await import("xlsx");
      } catch (err) {
        if (err?.code === "ERR_MODULE_NOT_FOUND" || (err?.message && err.message.includes("xlsx"))) {
          return res.status(400).json({
            message: "Excel (.xlsx/.xls) support requires the xlsx package. Use a CSV file instead (Save As CSV in Excel), or run in project root: npm install xlsx",
          });
        }
        throw err;
      }
      const wb = XLSX.read(buffer, { type: "buffer" });
      const first = wb.SheetNames[0];
      const sheet = wb.Sheets[first];
      const data = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
      if (!data.length) {
        return res.status(400).json({ message: "Excel file has no rows." });
      }
      const header = (data[0] || []).map((h) => String(h || "").trim().toLowerCase().replace(/\s/g, ""));
      const nameIdx = header.findIndex((h) => h === "name" || h === "fullname");
      const emailIdx = header.findIndex((h) => h === "email");
      const phoneIdx = header.findIndex((h) => h === "phone" || h === "mobile" || h === "tel");
      const sourceIdx = header.findIndex((h) => h === "source");
      for (let i = 1; i < data.length; i++) {
        const cells = data[i] || [];
        rows.push({
          name: String((nameIdx >= 0 ? cells[nameIdx] : cells[0]) || "").trim(),
          email: String((emailIdx >= 0 ? cells[emailIdx] : cells[1]) || "").trim(),
          phone: String((phoneIdx >= 0 ? cells[phoneIdx] : cells[2]) || "").trim(),
          source: String((sourceIdx >= 0 ? cells[sourceIdx] : "") || "").trim(),
        });
      }
    }

    rows = rows.filter((r) => r.name || r.email || r.phone);
    if (rows.length === 0) {
      return res.status(400).json({ message: "No valid rows (name, email, phone required)." });
    }

    const importDoc = await LeadImport.create({
      importedBy: req.user.id,
      fileName,
      rowCount: rows.length,
      status: "PENDING",
    });

    let successCount = 0;
    let duplicateCount = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const name = (row.name || "").toString().trim();
      const email = (row.email || "").toString().toLowerCase().trim();
      const phone = (row.phone != null ? row.phone : "").toString().trim();
      const source = (row.source || "").toString().trim() || undefined;

      if (!name || !email || !phone) {
        errors.push({ row: i + 1, message: "Missing name, email, or phone" });
        continue;
      }

      const existingLead = await Lead.findOne({ $or: [{ email }, { phone }] });
      const existingOwner = await PropertyOwner.findOne({ $or: [{ email }, { phone }] }).select("_id").lean();
      if (existingLead || existingOwner) {
        duplicateCount++;
        continue;
      }

      try {
        await Lead.create({ name, email, phone, source, status: "NEW" });
        successCount++;
      } catch (err) {
        errors.push({ row: i + 1, message: err.message || "Failed to create lead" });
      }
    }

    const errorCount = errors.length;
    importDoc.successCount = successCount;
    importDoc.duplicateCount = duplicateCount;
    importDoc.errorCount = errorCount;
    importDoc.errors = errors;
    importDoc.status = errorCount === rows.length ? "FAILED" : "COMPLETED";
    await importDoc.save();

    res.status(200).json({
      message: "Import completed",
      import: {
        _id: importDoc._id,
        rowCount: importDoc.rowCount,
        successCount: importDoc.successCount,
        duplicateCount: importDoc.duplicateCount,
        errorCount: importDoc.errorCount,
        status: importDoc.status,
        errors: importDoc.errors,
      },
    });
  } catch (error) {
    console.error("Error importing leads from Excel:", error);
    res.status(500).json({ message: "Failed to import leads", error: error.message });
  }
};

// ========== CALL LOGS (Phase 2) ==========

/**
 * GET /api/call-center/call-logs
 * Query: entityType, entityId, agent (agentId), from, to (date range on createdAt).
 */
export const getCallLogs = async (req, res) => {
  try {
    const { entityType, entityId, agent, from, to } = req.query;
    const filter = {};
    if (entityType) filter.entityType = entityType;
    if (entityId) filter.entityId = entityId;
    if (agent) filter.agent = agent;
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(from);
      if (to) filter.createdAt.$lte = new Date(to);
    }

    const callLogs = await CallLog.find(filter)
      .populate("agent", "fullName email")
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    res.status(200).json({ message: "Call logs retrieved successfully", callLogs });
  } catch (error) {
    console.error("Error fetching call logs:", error);
    res.status(500).json({ message: "Failed to fetch call logs", error: error.message });
  }
};

/**
 * GET /api/call-center/call-logs/:id
 */
export const getCallLogById = async (req, res) => {
  try {
    const callLog = await CallLog.findById(req.params.id).populate("agent", "fullName email").lean();
    if (!callLog) return res.status(404).json({ message: "Call log not found" });
    res.status(200).json({ message: "Call log retrieved successfully", callLog });
  } catch (error) {
    console.error("Error fetching call log:", error);
    res.status(500).json({ message: "Failed to fetch call log", error: error.message });
  }
};

/**
 * POST /api/call-center/call-logs
 * Body: { entityType, entityId, channel, outcome?, notes?, nextFollowUpAt?, callType?, actionRequired? }
 * agent = req.user.id
 */
export const createCallLog = async (req, res) => {
  try {
    const { entityType, entityId, channel, outcome, notes, nextFollowUpAt, callType, actionRequired } = req.body;
    if (!entityType || !entityId || !channel) {
      return res.status(400).json({ message: "entityType, entityId, and channel are required" });
    }
    const validEntityTypes = ["LEAD", "OWNER", "PROPERTY"];
    const validChannels = ["CALL", "WHATSAPP", "EMAIL"];
    const validCallTypes = ["LISTING_VERIFICATION", "DOCUMENT_REMINDER", "INSPECTION_CONFIRM", "CONTRACT_FOLLOWUP", "GENERAL_INQUIRY", "OTHER"];
    if (!validEntityTypes.includes(entityType) || !validChannels.includes(channel)) {
      return res.status(400).json({ message: "Invalid entityType or channel" });
    }
    if (callType != null && callType !== "" && !validCallTypes.includes(callType)) {
      return res.status(400).json({ message: "Invalid callType" });
    }

    const callLog = await CallLog.create({
      entityType,
      entityId,
      agent: req.user.id,
      channel,
      outcome: outcome || undefined,
      notes: notes || undefined,
      nextFollowUpAt: nextFollowUpAt ? new Date(nextFollowUpAt) : null,
      callType: callType && validCallTypes.includes(callType) ? callType : undefined,
      actionRequired: actionRequired ? String(actionRequired).trim() : undefined,
    });
    const populated = await CallLog.findById(callLog._id).populate("agent", "fullName email").lean();
    res.status(201).json({ message: "Call log created successfully", callLog: populated });
  } catch (error) {
    console.error("Error creating call log:", error);
    res.status(500).json({ message: "Failed to create call log", error: error.message });
  }
};

// ========== TASKS (Phase 2) ==========

/**
 * GET /api/call-center/tasks
 * Query: entityType, entityId, assignedTo, status, dueFrom, dueTo
 */
export const getTasks = async (req, res) => {
  try {
    const { entityType, entityId, assignedTo, status, dueFrom, dueTo } = req.query;
    const filter = {};
    if (entityType) filter.entityType = entityType;
    if (entityId) filter.entityId = entityId;
    if (assignedTo) filter.assignedTo = assignedTo;
    if (status) filter.status = status;
    if (dueFrom || dueTo) {
      filter.dueDate = {};
      if (dueFrom) filter.dueDate.$gte = new Date(dueFrom);
      if (dueTo) filter.dueDate.$lte = new Date(dueTo);
    }

    let tasks = await Task.find(filter)
      .populate("assignedTo", "fullName email")
      .sort({ dueDate: 1 })
      .limit(200)
      .lean();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    tasks = tasks.map((t) => {
      const due = t.dueDate ? new Date(t.dueDate) : null;
      const isOverdue = due && due < today && t.status === "OPEN";
      return { ...t, derivedStatus: isOverdue ? "OVERDUE" : t.status };
    });
    res.status(200).json({ message: "Tasks retrieved successfully", tasks });
  } catch (error) {
    console.error("Error fetching tasks:", error);
    res.status(500).json({ message: "Failed to fetch tasks", error: error.message });
  }
};

/**
 * GET /api/call-center/tasks/me
 * Current agent: tasks assigned to me. Query: date=today (default today + overdue).
 */
export const getTasksMe = async (req, res) => {
  try {
    const { date } = req.query;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const endOfToday = new Date(today);
    endOfToday.setHours(23, 59, 59, 999);

    const filter = { assignedTo: req.user.id };
    if (date === "today") {
      filter.dueDate = { $gte: today, $lte: endOfToday };
    } else {
      filter.$or = [
        { dueDate: { $gte: today, $lte: endOfToday } },
        { dueDate: { $lt: today }, status: "OPEN" },
      ];
    }

    let tasks = await Task.find(filter)
      .populate("assignedTo", "fullName email")
      .sort({ dueDate: 1 })
      .limit(100)
      .lean();
    tasks = tasks.map((t) => {
      const due = t.dueDate ? new Date(t.dueDate) : null;
      const isOverdue = due && due < today && t.status === "OPEN";
      return { ...t, derivedStatus: isOverdue ? "OVERDUE" : t.status };
    });
    res.status(200).json({ message: "My tasks retrieved successfully", tasks });
  } catch (error) {
    console.error("Error fetching tasks/me:", error);
    res.status(500).json({ message: "Failed to fetch my tasks", error: error.message });
  }
};

/**
 * GET /api/call-center/tasks/:id
 */
export const getTaskById = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id).populate("assignedTo", "fullName email").lean();
    if (!task) return res.status(404).json({ message: "Task not found" });
    res.status(200).json({ message: "Task retrieved successfully", task });
  } catch (error) {
    console.error("Error fetching task:", error);
    res.status(500).json({ message: "Failed to fetch task", error: error.message });
  }
};

/**
 * POST /api/call-center/tasks
 * Body: { entityType, entityId, type, assignedTo, dueDate, priority?, title?, description? }
 */
export const createTask = async (req, res) => {
  try {
    const { entityType, entityId, type, assignedTo, dueDate, priority, title, description } = req.body;
    if (!entityType || !entityId || !type || !assignedTo || !dueDate) {
      return res.status(400).json({
        message: "entityType, entityId, type, assignedTo, and dueDate are required",
      });
    }
    const validEntityTypes = ["LEAD", "OWNER", "PROPERTY"];
    const validTypes = [
      "CALLBACK", "DOC_REMINDER", "INSPECTION_CONFIRM", "CONTRACT_FOLLOWUP",
      "LEGALIZATION_FOLLOWUP", "FINANCE_FOLLOWUP", "GENERAL_FOLLOWUP", "ESCALATION",
    ];
    if (!validEntityTypes.includes(entityType) || !validTypes.includes(type)) {
      return res.status(400).json({ message: "Invalid entityType or type" });
    }

    const task = await Task.create({
      entityType,
      entityId,
      type,
      assignedTo,
      dueDate: new Date(dueDate),
      priority: priority || "MEDIUM",
      title: title || undefined,
      description: description || undefined,
      status: "OPEN",
    });
    const populated = await Task.findById(task._id).populate("assignedTo", "fullName email").lean();
    res.status(201).json({ message: "Task created successfully", task: populated });
  } catch (error) {
    console.error("Error creating task:", error);
    res.status(500).json({ message: "Failed to create task", error: error.message });
  }
};

/**
 * PATCH /api/call-center/tasks/:id
 * Body: { status?, completedAt?, priority?, title?, description?, dueDate? }
 * Only assignee or Admin/Super_Admin may update.
 */
export const updateTask = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: "Task not found" });
    const isAgent = req.user?.role === "Call_Center_Agent";
    if (isAgent && task.assignedTo && task.assignedTo.toString() !== req.user.id) {
      return res.status(403).json({ message: "You don't have permission to update this task. It is assigned to another agent." });
    }
    const { status, completedAt, priority, title, description, dueDate } = req.body;
    if (status !== undefined) {
      task.status = status;
      if (status === "DONE" && !task.completedAt) task.completedAt = new Date();
    }
    if (completedAt !== undefined) task.completedAt = completedAt ? new Date(completedAt) : null;
    if (priority !== undefined) task.priority = priority;
    if (title !== undefined) task.title = title;
    if (description !== undefined) task.description = description;
    if (dueDate !== undefined) task.dueDate = new Date(dueDate);
    await task.save();
    const populated = await Task.findById(task._id).populate("assignedTo", "fullName email").lean();
    res.status(200).json({ message: "Task updated successfully", task: populated });
  } catch (error) {
    console.error("Error updating task:", error);
    res.status(500).json({ message: "Failed to update task", error: error.message });
  }
};

// ========== FOLLOW-UPS / STUCK (Phase 3) ==========

const DEFAULT_STUCK_DAYS = {
  Request_Submission: 3,
  First_Inspection: 5,
  Inspection_Completed: 3,
  Inspection_Offer: 5,
  Contracting: 5,
  Preparation: 7,
  Second_Inspection: 5,
  Second_Inspection_Completed: 3,
  Legalization: 7,
  Photo_Shooting: 5,
  Pending: 3,
  Inspection: 5,
};

/**
 * GET /api/call-center/follow-ups/stuck
 * Properties stuck in a phase (updatedAt older than configured days). Query: phase (optional).
 */
export const getFollowUpsStuck = async (req, res) => {
  try {
    const { phase } = req.query;
    let stuckDaysByPhase = DEFAULT_STUCK_DAYS;
    try {
      const SystemSettings = (await import("../../models/SystemSettings.js")).default;
      const doc = await SystemSettings.findOne({ key: "callCenter" }).select("value").lean();
      if (doc?.value?.stuckDaysByPhase) stuckDaysByPhase = { ...DEFAULT_STUCK_DAYS, ...doc.value.stuckDaysByPhase };
    } catch (_) {}

    const now = new Date();
    const phases = phase ? [phase] : Object.keys(stuckDaysByPhase);
    const results = [];

    for (const p of phases) {
      const days = stuckDaysByPhase[p];
      if (!days) continue;
      const cutoff = new Date(now);
      cutoff.setDate(cutoff.getDate() - days);
      const list = await Property.find({ status: p, updatedAt: { $lt: cutoff } })
        .select("_id title status updatedAt owner")
        .populate("owner", "fullName email phone")
        .sort({ updatedAt: 1 })
        .limit(100)
        .lean();
      results.push(...list.map((prop) => ({ ...prop, phase: p, stuckDays: days })));
    }

    res.status(200).json({ message: "Stuck follow-ups retrieved", stuck: results });
  } catch (error) {
    console.error("Error fetching stuck follow-ups:", error);
    res.status(500).json({ message: "Failed to fetch stuck follow-ups", error: error.message });
  }
};

// ========== ANALYTICS (Phase 4) ==========

/**
 * GET /api/call-center/analytics/me
 * Current agent: callsToday, callbacksDueToday, overdueCount, conversionsThisMonth.
 */
export const getAnalyticsMe = async (req, res) => {
  try {
    const agentId = req.user.id;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(startOfToday);
    endOfToday.setHours(23, 59, 59, 999);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [callsToday, callbacksDueToday, overdueCount, conversionsThisMonth] = await Promise.all([
      CallLog.countDocuments({ agent: agentId, createdAt: { $gte: startOfToday, $lte: endOfToday } }),
      Task.countDocuments({
        assignedTo: agentId,
        type: "CALLBACK",
        status: "OPEN",
        dueDate: { $gte: startOfToday, $lte: endOfToday },
      }),
      Task.countDocuments({ assignedTo: agentId, status: "OPEN", dueDate: { $lt: startOfToday } }),
      Lead.countDocuments({
        status: "CONVERTED",
        assignedTo: agentId,
        convertedAt: { $gte: startOfMonth },
      }),
    ]);

    res.status(200).json({
      message: "Analytics (me) retrieved",
      analytics: { callsToday, callbacksDueToday, overdueCount, conversionsThisMonth },
    });
  } catch (error) {
    console.error("Error fetching analytics/me:", error);
    res.status(500).json({ message: "Failed to fetch analytics", error: error.message });
  }
};

/**
 * GET /api/call-center/analytics/team
 * Per-agent stats. Admin, Super_Admin only.
 */
export const getAnalyticsTeam = async (req, res) => {
  try {
    if (req.user?.role === "Call_Center_Agent") {
      return res.status(403).json({ message: "Only Admin or Super Admin can access team analytics" });
    }
    const User = (await import("../../models/User.js")).default;
    const Role = (await import("../../models/Role.js")).default;
    const role = await Role.findOne({ name: "Call_Center_Agent" }).select("_id").lean();
    if (!role) return res.status(200).json({ message: "No call center agents", agents: [] });

    const agents = await User.find({ role: role._id }).select("_id fullName email").lean();
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const agentsWithStats = await Promise.all(
      agents.map(async (agent) => {
        const [callsCount, conversions, overdueTasks] = await Promise.all([
          CallLog.countDocuments({ agent: agent._id }),
          Lead.countDocuments({ status: "CONVERTED", assignedTo: agent._id, convertedAt: { $gte: startOfMonth } }),
          Task.countDocuments({ assignedTo: agent._id, status: "OPEN", dueDate: { $lt: now } }),
        ]);
        return {
          _id: agent._id,
          fullName: agent.fullName,
          email: agent.email,
          callsCount,
          conversionsThisMonth: conversions,
          overdueTasks,
        };
      })
    );

    res.status(200).json({ message: "Team analytics retrieved", agents: agentsWithStats });
  } catch (error) {
    console.error("Error fetching analytics/team:", error);
    res.status(500).json({ message: "Failed to fetch team analytics", error: error.message });
  }
};

/**
 * GET /api/call-center/analytics/global
 * Funnel, conversion rate, total calls, stuck count, task completion, import stats. Super_Admin only.
 */
export const getAnalyticsGlobal = async (req, res) => {
  try {
    const role = String(req.user?.role || "").trim();
    const isSuperAdmin = role === "Super_Admin" || role === "Super Admin";
    if (!isSuperAdmin) {
      return res.status(403).json({ message: "Only Super Admin can access global analytics" });
    }

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [leadStatusCounts, totalLeads, convertedLeads, totalCalls, taskStats, importStats, stuckCount] = await Promise.all([
      Lead.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      Lead.countDocuments(),
      Lead.countDocuments({ status: "CONVERTED" }),
      CallLog.countDocuments(),
      Task.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      LeadImport.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Property.countDocuments({
        status: { $in: Object.keys(DEFAULT_STUCK_DAYS) },
        updatedAt: { $lt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
      }),
    ]);

    const funnelByStatus = Object.fromEntries((leadStatusCounts || []).map((s) => [s._id, s.count]));
    const taskByStatus = Object.fromEntries((taskStats || []).map((s) => [s._id, s.count]));
    const openTasks = taskByStatus.OPEN || 0;
    const doneTasks = taskByStatus.DONE || 0;
    const completionRate = openTasks + doneTasks > 0 ? Math.round((doneTasks / (openTasks + doneTasks)) * 100) : 0;

    res.status(200).json({
      message: "Global analytics retrieved",
      analytics: {
        funnelByStatus,
        totalLeads,
        convertedLeads,
        conversionRate: totalLeads > 0 ? Math.round((convertedLeads / totalLeads) * 100) : 0,
        totalCalls: totalCalls,
        stuckCount,
        taskCompletionRate: completionRate,
        importStats: Object.fromEntries((importStats || []).map((s) => [s._id, s.count])),
      },
    });
  } catch (error) {
    console.error("Error fetching analytics/global:", error);
    res.status(500).json({ message: "Failed to fetch global analytics", error: error.message });
  }
};
