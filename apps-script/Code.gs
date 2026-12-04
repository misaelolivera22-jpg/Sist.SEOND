const SEOND = {
  title: 'SEOND | Gestão da Produção',
  properties: PropertiesService.getScriptProperties(),
  sheets: {
    machines: 'Máquinas',
    operators: 'Operadores',
    shifts: 'Turnos',
    events: 'Ocorrências',
    settings: 'Configurações',
    admins: 'Administradores',
    audit: 'Auditoria',
  },
  headers: {
    machines: ['id', 'name', 'sector', 'targetSpeed', 'speedUnit', 'targetOee', 'planned1', 'planned2', 'planned3', 'active'],
    operators: ['id', 'name', 'registration', 'sector', 'active'],
    shifts: ['id', 'date', 'shift', 'machineId', 'operatorName', 'operatorRegistration', 'status', 'startedAt', 'finishedAt', 'grossProductionKg', 'avgSpeed', 'calculatedOee', 'plannedMinutes', 'createdBy'],
    events: ['id', 'shiftId', 'type', 'timestamp', 'payloadJson', 'createdBy', 'deletedAt', 'deletedBy'],
    settings: ['key', 'value'],
    admins: ['email', 'active'],
    audit: ['timestamp', 'actor', 'action', 'entityId', 'detailsJson'],
  },
  shiftNames: ['1º Turno', '2º Turno', '3º Turno'],
  eventTypes: ['scrap', 'glue', 'downtime'],
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle(SEOND.title)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function setupSeond() {
  const properties = SEOND.properties;
  const existingId = properties.getProperty('SPREADSHEET_ID');
  if (existingId) {
    return {
      message: 'A planilha SEOND já está configurada. Nenhum dado foi alterado.',
      url: SpreadsheetApp.openById(existingId).getUrl(),
    };
  }

  const ownerEmail = Session.getEffectiveUser().getEmail().toLowerCase();
  if (!ownerEmail || ownerEmail.indexOf('@') < 1) {
    throw new Error('Não foi possível identificar a conta Google que executou a instalação.');
  }

  const spreadsheet = SpreadsheetApp.create('SEOND - Dados de Produção');

  createSheet_(spreadsheet, SEOND.sheets.machines, SEOND.headers.machines, [
    ['ond-01', 'Onduladeira SEOND 01', 'Onduladeira', 180, 'm/min', 85, 480, 480, 480, true],
  ]);
  createSheet_(spreadsheet, SEOND.sheets.operators, SEOND.headers.operators, [
    ['op-1', 'Carlos Eduardo', '4092', 'Onduladeira', true],
    ['op-2', 'Marcos Vinícius', '4105', 'Conversão', true],
  ]);
  createSheet_(spreadsheet, SEOND.sheets.shifts, SEOND.headers.shifts);
  createSheet_(spreadsheet, SEOND.sheets.events, SEOND.headers.events);
  createSheet_(spreadsheet, SEOND.sheets.settings, SEOND.headers.settings, [
    ['sectors', JSON.stringify(['Onduladeira', 'Conversão', 'Acabamento', 'Qualidade'])],
    ['defects', JSON.stringify([
      { id: 'def-1', title: 'Acerto de Máquina / Setup', category: 'REFUGO' },
      { id: 'def-2', title: 'Troca de Bobina / Emenda', category: 'REFUGO' },
      { id: 'def-3', title: 'Descolamento / Falha de Cola', category: 'REFUGO' },
      { id: 'def-4', title: 'Canoa / Empenamento', category: 'REFUGO' },
      { id: 'def-5', title: 'Setup / Troca de Pedido', category: 'PARADA' },
      { id: 'def-6', title: 'Manutenção Mecânica', category: 'PARADA' },
      { id: 'def-7', title: 'Manutenção Elétrica', category: 'PARADA' },
      { id: 'def-8', title: 'Falta de Papel / Insumo', category: 'PARADA' },
    ])],
    ['corporateEmails', JSON.stringify([])],
  ]);
  createSheet_(spreadsheet, SEOND.sheets.admins, SEOND.headers.admins, [[ownerEmail, true]]);
  createSheet_(spreadsheet, SEOND.sheets.audit, SEOND.headers.audit);
  const defaultSheet = spreadsheet.getSheetByName('Sheet1');
  if (defaultSheet) spreadsheet.deleteSheet(defaultSheet);
  const backupFolderId = DriveApp.createFolder('SEOND - Backups').getId();
  properties.setProperties({
    SPREADSHEET_ID: spreadsheet.getId(),
    COMPANY_DOMAIN: ownerEmail.split('@').pop(),
    REVISION: '1',
    BACKUP_FOLDER_ID: backupFolderId,
  });

  return {
    message: 'Base SEOND criada. Guarde o link da planilha; os dados não serão compartilhados com os operadores.',
    url: spreadsheet.getUrl(),
    ownerEmail: ownerEmail,
    companyDomain: properties.getProperty('COMPANY_DOMAIN'),
  };
}

function getAppData(sinceRevision) {
  const user = requireUser_();
  const revision = getRevision_();
  if (Number(sinceRevision) === revision) {
    return { revision: revision, unchanged: true, user: user };
  }
  return {
    revision: revision,
    unchanged: false,
    user: user,
    canAdmin: user.role === 'admin',
    adminEmails: user.role === 'admin'
      ? readRecords_(SEOND.sheets.admins).filter(function (item) { return item.active !== false; }).map(function (item) { return String(item.email); })
      : [],
    machines: readRecords_(SEOND.sheets.machines).filter(function (item) { return item.active !== false; }),
    operators: readRecords_(SEOND.sheets.operators).filter(function (item) { return item.active !== false; }),
    sessions: readSessions_(),
    config: readConfig_(),
  };
}

function mutate(command, payload) {
  const user = requireUser_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('O sistema está processando outro apontamento. Aguarde alguns segundos e tente novamente.');
  }

  let result;
  try {
    switch (command) {
      case 'startShift':
        result = startShift_(payload, user);
        break;
      case 'addEvent':
        result = addEvent_(payload, user);
        break;
      case 'deleteEvent':
        result = deleteEvent_(payload, user);
        break;
      case 'finishShift':
        result = finishShift_(payload, user);
        break;
      case 'saveMachine':
        requireAdmin_(user);
        result = saveMachine_(payload);
        break;
      case 'deactivateMachine':
        requireAdmin_(user);
        result = deactivateRecord_(SEOND.sheets.machines, payload.id);
        break;
      case 'saveOperator':
        requireAdmin_(user);
        result = saveOperator_(payload);
        break;
      case 'deactivateOperator':
        requireAdmin_(user);
        result = deactivateRecord_(SEOND.sheets.operators, payload.id);
        break;
      case 'saveConfig':
        requireAdmin_(user);
        result = saveConfig_(payload);
        break;
      case 'saveAdmin':
        requireAdmin_(user);
        result = saveAdmin_(payload, user);
        break;
      case 'importLegacy':
        requireAdmin_(user);
        result = importLegacy_(payload);
        break;
      default:
        throw new Error('Ação não reconhecida.');
    }

    incrementRevision_();
    audit_(user.email, command, payload && (payload.id || payload.shiftId), payload || {});
  } finally {
    lock.releaseLock();
  }

  return { result: result, data: getAppData() };
}

function previewLegacyImport(rawJson) {
  const user = requireUser_();
  requireAdmin_(user);
  const source = parseLegacy_(rawJson);
  const history = legacyHistory_(source);
  const active = legacyActiveShifts_(source);
  return {
    sessions: history.length,
    activeSessions: active.length,
    machines: (source.machines || []).length,
    operators: (source.adminConfig && source.adminConfig.operators || []).length,
    dateRange: history.length ? {
      first: history.map(function (item) { return item.date; }).sort()[0],
      last: history.map(function (item) { return item.date; }).sort().pop(),
    } : null,
    exampleSessions: history.slice(0, 3).map(function (item) {
      return { date: item.date, shift: item.shift, machineId: item.machineId, operatorName: item.operatorName };
    }),
    warning: 'Confira as datas e os turnos antes de importar. Registros existentes com o mesmo ID serão ignorados.',
  };
}

function createDailyBackup() {
  const id = SEOND.properties.getProperty('SPREADSHEET_ID');
  const folderId = SEOND.properties.getProperty('BACKUP_FOLDER_ID');
  if (!id || !folderId) throw new Error('Execute setupSeond antes de agendar backups.');
  const date = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HHmm');
  return DriveApp.getFileById(id).makeCopy('SEOND-backup-' + date, DriveApp.getFolderById(folderId)).getUrl();
}

function installDailyBackupTrigger() {
  requireAdmin_(requireUser_());
  const triggers = ScriptApp.getProjectTriggers();
  if (triggers.some(function (trigger) { return trigger.getHandlerFunction() === 'createDailyBackup'; })) {
    return 'O backup diário já está agendado.';
  }
  ScriptApp.newTrigger('createDailyBackup').timeBased().everyDays(1).atHour(2).create();
  return 'Backup automático diário agendado para aproximadamente 2h.';
}

function createSheet_(spreadsheet, name, headers, rows) {
  const sheet = spreadsheet.insertSheet(name);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length)
    .setBackground('#0f2c4c')
    .setFontColor('#ffffff')
    .setFontWeight('bold');
  if (rows && rows.length) sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  sheet.autoResizeColumns(1, headers.length);
  return sheet;
}

function getSpreadsheet_() {
  const id = SEOND.properties.getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('A base do SEOND ainda não foi criada. Execute setupSeond no editor do Apps Script.');
  return SpreadsheetApp.openById(id);
}

function getSheet_(name) {
  const sheet = getSpreadsheet_().getSheetByName(name);
  if (!sheet) throw new Error('A aba "' + name + '" não existe. Não altere os nomes das abas da base.');
  return sheet;
}

function readRecords_(sheetName) {
  const sheet = getSheet_(sheetName);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0];
  return values.slice(1).filter(function (row) { return row[0] !== ''; }).map(function (row) {
    const item = {};
    headers.forEach(function (header, index) {
      item[header] = row[index];
    });
    return item;
  });
}

function readSessions_() {
  const shifts = readRecords_(SEOND.sheets.shifts).map(normalizeShift_);
  const events = readRecords_(SEOND.sheets.events)
    .filter(function (event) { return !event.deletedAt; })
    .map(function (event) {
      const payload = JSON.parse(event.payloadJson || '{}');
      payload.id = event.id;
      payload.timestamp = event.timestamp;
      payload.createdBy = event.createdBy;
      payload.type = event.type;
      return { shiftId: event.shiftId, event: payload };
    });
  const byShift = {};
  events.forEach(function (item) {
    if (!byShift[item.shiftId]) byShift[item.shiftId] = [];
    byShift[item.shiftId].push(item.event);
  });
  return shifts.map(function (shift) {
    const items = byShift[shift.id] || [];
    shift.scraps = items.filter(function (item) { return item.type === 'scrap'; });
    shift.glueConsumptions = items.filter(function (item) { return item.type === 'glue'; });
    shift.downtimes = items.filter(function (item) { return item.type === 'downtime'; });
    return shift;
  });
}

function normalizeShift_(row) {
  return {
    id: String(row.id),
    date: String(row.date),
    shift: String(row.shift),
    machineId: String(row.machineId),
    operatorName: String(row.operatorName),
    operatorRegistration: String(row.operatorRegistration || ''),
    status: String(row.status),
    startedAt: String(row.startedAt),
    finishedAt: row.finishedAt ? String(row.finishedAt) : '',
    grossProductionKg: Number(row.grossProductionKg) || 0,
    avgSpeed: Number(row.avgSpeed) || 0,
    calculatedOee: Number(row.calculatedOee) || 0,
    plannedMinutes: Number(row.plannedMinutes) || 0,
    createdBy: String(row.createdBy || ''),
  };
}

function readConfig_() {
  const records = readRecords_(SEOND.sheets.settings);
  const config = {};
  records.forEach(function (row) {
    try { config[row.key] = JSON.parse(row.value); }
    catch (error) { throw new Error('Configuração inválida na chave "' + row.key + '".'); }
  });
  return {
    sectors: config.sectors || [],
    defects: config.defects || [],
    corporateEmails: config.corporateEmails || [],
    shiftNames: SEOND.shiftNames.slice(),
  };
}

function requireUser_() {
  const email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  const domain = SEOND.properties.getProperty('COMPANY_DOMAIN');
  if (!email) {
    throw new Error('O Google não informou sua conta. Publique o Web App restrito ao domínio Penha e teste com uma conta corporativa.');
  }
  if (!domain || email.split('@').pop() !== domain) {
    throw new Error('Acesse o SEOND usando uma conta Google do domínio autorizado da empresa.');
  }
  const admins = readRecords_(SEOND.sheets.admins);
  const isAdmin = admins.some(function (item) {
    return String(item.email).toLowerCase() === email && item.active !== false;
  });
  return { email: email, role: isAdmin ? 'admin' : 'operator' };
}

function requireAdmin_(user) {
  if (!user || user.role !== 'admin') throw new Error('Esta operação exige perfil administrativo.');
}

function getRevision_() {
  return Number(SEOND.properties.getProperty('REVISION')) || 1;
}

function incrementRevision_() {
  SEOND.properties.setProperty('REVISION', String(getRevision_() + 1));
}

function audit_(actor, action, entityId, details) {
  const safeDetails = JSON.stringify(details || {}).slice(0, 4000);
  getSheet_(SEOND.sheets.audit).appendRow([new Date(), actor, action, entityId || '', safeDetails]);
}

function findRow_(sheetName, id) {
  const sheet = getSheet_(sheetName);
  const values = sheet.getDataRange().getValues();
  for (let index = 1; index < values.length; index += 1) {
    if (String(values[index][0]) === String(id)) return { sheet: sheet, row: index + 1, values: values[index] };
  }
  return null;
}

function findShift_(id) {
  const row = findRow_(SEOND.sheets.shifts, id);
  if (!row) throw new Error('Turno não encontrado.');
  return { sheet: row.sheet, row: row.row, shift: normalizeShift_(rowToObject_(SEOND.headers.shifts, row.values)) };
}

function rowToObject_(headers, values) {
  const object = {};
  headers.forEach(function (header, index) { object[header] = values[index]; });
  return object;
}

function startShift_(payload, user) {
  validateShift_(payload);
  const machine = findRow_(SEOND.sheets.machines, payload.machineId);
  const operator = payload.operatorRegistration
    ? readRecords_(SEOND.sheets.operators).find(function (item) {
      return item.active !== false && String(item.registration) === String(payload.operatorRegistration);
    })
    : null;
  if (!machine || machine.values[9] === false) throw new Error('A máquina selecionada não está ativa.');
  if (!operator) throw new Error('Selecione um operador ativo.');

  const openShift = readRecords_(SEOND.sheets.shifts).find(function (row) {
    return String(row.machineId) === String(payload.machineId) && row.status === 'EM_ANDAMENTO';
  });
  if (openShift) throw new Error('Esta máquina já possui um turno em andamento. Abra o apontamento existente.');

  const planned = Number(payload.plannedMinutes);
  if (!Number.isInteger(planned) || planned < 1 || planned > 1440) {
    throw new Error('Informe o tempo planejado de produção em minutos (de 1 a 1440).');
  }
  const id = Utilities.getUuid();
  getSheet_(SEOND.sheets.shifts).appendRow([
    id, payload.date, payload.shift, payload.machineId, String(operator.name),
    payload.operatorRegistration || '', 'EM_ANDAMENTO', new Date().toISOString(), '',
    0, 0, 0, planned, user.email,
  ]);
  return { id: id };
}

function validateShift_(payload) {
  if (!payload || !payload.machineId || !payload.operatorRegistration || !payload.date) {
    throw new Error('Preencha a data, máquina e operador responsável.');
  }
  if (SEOND.shiftNames.indexOf(payload.shift) < 0) throw new Error('Selecione um turno válido.');
  const date = new Date(payload.date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.date) || Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== payload.date) {
    throw new Error('Data inválida.');
  }
}

function addEvent_(payload, user) {
  if (!payload || SEOND.eventTypes.indexOf(payload.type) < 0) throw new Error('Tipo de ocorrência inválido.');
  const found = findShift_(payload.shiftId);
  if (found.shift.status !== 'EM_ANDAMENTO') throw new Error('Só é possível registrar ocorrências em um turno aberto.');
  const item = payload.entry || {};
  const amount = payload.type === 'scrap' ? Number(item.weightKg)
    : payload.type === 'glue' ? Number(item.litersOrKg)
      : Number(item.durationMinutes);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Informe uma quantidade ou duração maior que zero.');
  const record = Object.assign({}, item, { id: Utilities.getUuid(), timestamp: new Date().toISOString() });
  getSheet_(SEOND.sheets.events).appendRow([
    record.id, payload.shiftId, payload.type, record.timestamp, JSON.stringify(record), user.email, '', '',
  ]);
  return record;
}

function deleteEvent_(payload, user) {
  const foundShift = findShift_(payload.shiftId);
  if (foundShift.shift.status !== 'EM_ANDAMENTO') throw new Error('O turno já foi encerrado.');
  const found = findRow_(SEOND.sheets.events, payload.eventId);
  if (!found || String(found.values[1]) !== String(payload.shiftId) || found.values[6]) {
    throw new Error('Ocorrência não encontrada ou já removida.');
  }
  if (String(found.values[5]).toLowerCase() !== user.email && user.role !== 'admin') {
    throw new Error('Só o autor da ocorrência ou um administrador pode removê-la.');
  }
  found.sheet.getRange(found.row, 7, 1, 2).setValues([[new Date().toISOString(), user.email]]);
  return { deleted: true };
}

function finishShift_(payload, user) {
  const found = findShift_(payload.shiftId);
  const shift = found.shift;
  if (shift.status !== 'EM_ANDAMENTO') throw new Error('Este turno já foi encerrado.');
  const gross = Number(payload.grossProductionKg);
  const speed = Number(payload.avgSpeed);
  const planned = shift.plannedMinutes;
  if (!Number.isFinite(gross) || gross <= 0 || !Number.isFinite(speed) || speed <= 0) {
    throw new Error('Informe produção bruta e velocidade média maiores que zero.');
  }
  const events = readRecords_(SEOND.sheets.events).filter(function (event) {
    return String(event.shiftId) === shift.id && !event.deletedAt;
  });
  const scrap = events.filter(function (event) { return event.type === 'scrap'; })
    .reduce(function (sum, event) { return sum + (Number(JSON.parse(event.payloadJson).weightKg) || 0); }, 0);
  const downtime = events.filter(function (event) { return event.type === 'downtime'; })
    .reduce(function (sum, event) { return sum + (Number(JSON.parse(event.payloadJson).durationMinutes) || 0); }, 0);
  if (gross < scrap) throw new Error('A produção bruta não pode ser menor que o refugo registrado.');

  const machine = readRecords_(SEOND.sheets.machines).find(function (item) {
    return String(item.id) === shift.machineId;
  });
  if (!machine) throw new Error('A máquina deste turno não foi encontrada.');
  const availability = Math.max(0, (planned - downtime) / planned);
  const performance = Math.min(1.2, speed / (Number(machine.targetSpeed) || speed));
  const quality = (gross - scrap) / gross;
  const oee = Number((availability * performance * quality * 100).toFixed(1));

  const finishedAt = new Date().toISOString();
  const values = found.sheet.getRange(found.row, 1, 1, SEOND.headers.shifts.length).getValues()[0];
  values[6] = 'FINALIZADO';
  values[8] = finishedAt;
  values[9] = gross;
  values[10] = speed;
  values[11] = oee;
  found.sheet.getRange(found.row, 1, 1, values.length).setValues([values]);
  return { id: shift.id, calculatedOee: oee, plannedMinutes: planned, downtimeMinutes: downtime };
}

function saveMachine_(payload) {
  if (!payload || !String(payload.name || '').trim()) throw new Error('Informe o nome da máquina.');
  const duplicateName = readRecords_(SEOND.sheets.machines).some(function (machine) {
    return machine.active !== false && String(machine.name).toLowerCase() === String(payload.name).trim().toLowerCase() &&
      String(machine.id) !== String(payload.id || '');
  });
  if (duplicateName) throw new Error('Já existe uma máquina ativa com esse nome.');
  const values = [
    payload.id || Utilities.getUuid(), String(payload.name).trim(), String(payload.sector || '').trim(),
    positiveNumber_(payload.targetSpeed, 'Meta de velocidade'),
    String(payload.speedUnit || 'm/min'), boundedNumber_(payload.targetOee, 0, 100, 'Meta de OEE'),
    plannedNumber_(payload.planned1), plannedNumber_(payload.planned2), plannedNumber_(payload.planned3), true,
  ];
  upsertRow_(SEOND.sheets.machines, values);
  return { id: values[0] };
}

function saveOperator_(payload) {
  if (!payload || !String(payload.name || '').trim()) throw new Error('Informe o nome do operador.');
  const duplicateRegistration = readRecords_(SEOND.sheets.operators).some(function (operator) {
    return operator.active !== false && String(operator.registration) === String(payload.registration || '').trim() &&
      String(operator.id) !== String(payload.id || '');
  });
  if (payload.registration && duplicateRegistration) throw new Error('Já existe um operador ativo com essa matrícula.');
  const values = [
    payload.id || Utilities.getUuid(), String(payload.name).trim(),
    String(payload.registration || '').trim(), String(payload.sector || '').trim(), true,
  ];
  upsertRow_(SEOND.sheets.operators, values);
  return { id: values[0] };
}

function upsertRow_(sheetName, values) {
  const sheet = getSheet_(sheetName);
  const found = findRow_(sheetName, values[0]);
  if (found) sheet.getRange(found.row, 1, 1, values.length).setValues([values]);
  else sheet.appendRow(values);
}

function deactivateRecord_(sheetName, id) {
  const found = findRow_(sheetName, id);
  if (!found) throw new Error('Registro não encontrado.');
  const activeColumn = SEOND.headers[sheetName === SEOND.sheets.machines ? 'machines' : 'operators'].length;
  found.sheet.getRange(found.row, activeColumn).setValue(false);
  return { deactivated: true };
}

function saveConfig_(payload) {
  const allowed = ['sectors', 'defects', 'corporateEmails'];
  const sheet = getSheet_(SEOND.sheets.settings);
  const existing = readRecords_(SEOND.sheets.settings);
  allowed.forEach(function (key) {
    if (!Object.prototype.hasOwnProperty.call(payload, key)) return;
    if (!Array.isArray(payload[key])) throw new Error('Formato inválido para ' + key + '.');
    const index = existing.findIndex(function (item) { return item.key === key; });
    const row = index < 0 ? sheet.getLastRow() + 1 : index + 2;
    sheet.getRange(row, 1, 1, 2).setValues([[key, JSON.stringify(payload[key])]]);
  });
  return { saved: true };
}

function saveAdmin_(payload, user) {
  const email = String(payload.email || '').trim().toLowerCase();
  const domain = SEOND.properties.getProperty('COMPANY_DOMAIN');
  if (!email || email.split('@').pop() !== domain) {
    throw new Error('Informe uma conta do domínio corporativo autorizado.');
  }
  const sheet = getSheet_(SEOND.sheets.admins);
  const found = findRow_(SEOND.sheets.admins, email);
  if (payload.active === false && email === user.email) {
    throw new Error('Não é permitido remover seu próprio acesso administrativo.');
  }
  if (found) found.sheet.getRange(found.row, 2).setValue(payload.active !== false);
  else sheet.appendRow([email, true]);
  return { saved: true };
}

function positiveNumber_(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(label + ' deve ser maior que zero.');
  return number;
}

function boundedNumber_(value, min, max, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new Error(label + ' deve estar entre ' + min + ' e ' + max + '.');
  }
  return number;
}

function plannedNumber_(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 1440) {
    throw new Error('Configure o tempo planejado de 1 a 1440 minutos para cada turno da máquina.');
  }
  return number;
}

function parseLegacy_(rawJson) {
  let source;
  try { source = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson; }
  catch (error) { throw new Error('O arquivo selecionado não contém JSON válido.'); }
  if (Array.isArray(source)) return { history: source };
  if (source && source.state && typeof source.state === 'object') return source.state;
  if (source && typeof source === 'object') return source;
  throw new Error('Formato de histórico não reconhecido.');
}

function legacyHistory_(source) {
  if (Array.isArray(source)) return source;
  return Array.isArray(source.history) ? source.history : [];
}

function legacyActiveShifts_(source) {
  if (Array.isArray(source.activeShifts)) return source.activeShifts;
  return source.activeShift ? [source.activeShift] : [];
}

function importLegacy_(payload) {
  const source = parseLegacy_(payload.rawJson);
  const machineSheet = getSheet_(SEOND.sheets.machines);
  const operatorSheet = getSheet_(SEOND.sheets.operators);
  const knownMachines = new Set(readRecords_(SEOND.sheets.machines).map(function (item) { return String(item.id); }));
  const knownOperators = new Set(readRecords_(SEOND.sheets.operators).map(function (item) { return String(item.id); }));
  const knownShifts = new Set(readRecords_(SEOND.sheets.shifts).map(function (item) { return String(item.id); }));
  const knownEvents = new Set(readRecords_(SEOND.sheets.events).map(function (item) { return String(item.id); }));
  const shifts = legacyHistory_(source);
  const active = legacyActiveShifts_(source);
  let importedShifts = 0;
  let importedEvents = 0;

  (source.machines || []).forEach(function (machine) {
    if (!machine.id || knownMachines.has(String(machine.id))) return;
    machineSheet.appendRow([
      machine.id, machine.name || machine.id, machine.sector || '', Number(machine.targetSpeed) || 1,
      machine.speedUnit || 'm/min', Number(machine.targetOee) || 85, 480, 480, 480, true,
    ]);
    knownMachines.add(String(machine.id));
  });
  (((source.adminConfig || {}).operators) || []).forEach(function (operator) {
    if (!operator.id || knownOperators.has(String(operator.id))) return;
    operatorSheet.appendRow([
      operator.id, operator.name || '', operator.registration || '', operator.sector || '', true,
    ]);
    knownOperators.add(String(operator.id));
  });

  shifts.forEach(function (shift) {
    if (!shift.id || knownShifts.has(String(shift.id))) return;
    importShift_(shift, 'FINALIZADO', userEmail_());
    knownShifts.add(String(shift.id));
    importedShifts += 1;
    importedEvents += importEvents_(shift, knownEvents);
  });
  active.forEach(function (shift) {
    if (!shift.id || knownShifts.has(String(shift.id))) return;
    const activeForMachine = readRecords_(SEOND.sheets.shifts).some(function (row) {
      return String(row.machineId) === String(shift.machineId) && row.status === 'EM_ANDAMENTO';
    });
    if (activeForMachine) return;
    importShift_(shift, 'EM_ANDAMENTO', userEmail_());
    knownShifts.add(String(shift.id));
    importedShifts += 1;
    importedEvents += importEvents_(shift, knownEvents);
  });
  return { importedShifts: importedShifts, importedEvents: importedEvents, skippedDuplicates: shifts.length + active.length - importedShifts };
}

function importShift_(shift, status, actor) {
  const machine = readRecords_(SEOND.sheets.machines).find(function (item) {
    return String(item.id) === String(shift.machineId);
  });
  if (!machine) {
    getSheet_(SEOND.sheets.machines).appendRow([
      shift.machineId || 'unknown', shift.machineId || 'Máquina importada', '', 1, 'm/min', 85, 480, 480, 480, true,
    ]);
  }
  const planned = Number(shift.plannedMinutes) || 480;
  getSheet_(SEOND.sheets.shifts).appendRow([
    shift.id, shift.date || '', shift.shift || '1º Turno', shift.machineId || '',
    shift.operatorName || '', shift.operatorRegistration || '', status,
    shift.startedAt || '', shift.finishedAt || '', Number(shift.grossProductionKg) || 0,
    Number(shift.avgSpeed) || 0, Number(shift.calculatedOee) || 0, planned, actor,
  ]);
}

function importEvents_(shift, knownEvents) {
  let count = 0;
  const sets = [
    ['scrap', shift.scraps || []],
    ['glue', shift.glueConsumptions || []],
    ['downtime', shift.downtimes || []],
  ];
  sets.forEach(function (set) {
    set[1].forEach(function (event) {
      const id = String(event.id || Utilities.getUuid());
      if (knownEvents.has(id)) return;
      const timestamp = event.timestamp || event.startTime || new Date().toISOString();
      const payload = Object.assign({}, event, { id: id, timestamp: timestamp });
      getSheet_(SEOND.sheets.events).appendRow([
        id, shift.id, set[0], timestamp, JSON.stringify(payload), 'importação', '', '',
      ]);
      knownEvents.add(id);
      count += 1;
    });
  });
  return count;
}

function userEmail_() {
  return Session.getActiveUser().getEmail().toLowerCase();
}
