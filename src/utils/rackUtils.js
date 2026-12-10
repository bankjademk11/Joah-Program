// --- Smart Automation Rules (Per-Branch Rack Layout) ---
// Each location now has format: ZONE-LEVEL-SECTION (e.g., G01-L1-1, G01-L1-2, ...)
// Rules are organized by branch_id — each branch has its own layout

const MEGAMALL_ALL_RACKS = (() => {
    const all = [];
    // MSA01-30 (Section 1-4, Level 1-4)
    for (let r = 1; r <= 30; r++) {
        for (let s = 1; s <= 4; s++) {
            for (let l = 1; l <= 4; l++) { all.push(`MSA${String(r).padStart(2, '0')}-${s}-${l}`); }
        }
    }
    // MSW01-31 (Section 1-4, Level 1-4) (Excluding MSW27-29)
    for (let r = 1; r <= 31; r++) {
        if (r >= 27 && r <= 29) continue; // Skip MSW27, MSW28, MSW29
        for (let s = 1; s <= 4; s++) {
            for (let l = 1; l <= 4; l++) { all.push(`MSW${String(r).padStart(2, '0')}-${s}-${l}`); }
        }
    }
    // MSB01-30 (Level 1-3)
    for (let r = 1; r <= 30; r++) {
        for (let l = 1; l <= 3; l++) { all.push(`MSB${String(r).padStart(2, '0')}-${l}`); }
    }
    // MSC01-30 (Level 1-3)
    for (let r = 1; r <= 30; r++) {
        for (let l = 1; l <= 3; l++) { all.push(`MSC${String(r).padStart(2, '0')}-${l}`); }
    }
    // MSD01-30 (Section 1-4, Level 1-4)
    for (let r = 1; r <= 30; r++) {
        for (let s = 1; s <= 4; s++) {
            for (let l = 1; l <= 4; l++) { all.push(`MSD${String(r).padStart(2, '0')}-${s}-${l}`); }
        }
    }
    // MSL01-20 (ໂລພື້ນ — Floor locations, no section/level)
    for (let r = 1; r <= 20; r++) {
        all.push(`MSL${String(r).padStart(2, '0')}`);
    }
    return all;
})();

// ໂລຫຼັງຮ້ານ SV (Warehouse Racks) SV001-SV045 ສຳລັບສາຂາ ສົມຫວັງ (ໃຊ້ເກັບເຄື່ອງໄດ້ທຸກ Category)
export const SV_WAREHOUSE_RACKS = Array.from(
    { length: 45 },
    (_, i) => `SV${String(i + 1).padStart(3, '0')}`
);


const BRANCH_RACK_RULES = {
    // ══════════════════════════════════════════════
    // ສີວິໄລ — Rack Layout (from MapLayoutSVL.md — updated 2026-03-12)
    // ══════════════════════════════════════════════
    'ສີວິໄລ': {
        'KITCHEN': [
            // G01-G16 = rack shelves (Level 1-5, Section 1-4)
            { zones: ['G01', 'G02', 'G03', 'G04', 'G05', 'G06', 'G07', 'G08', 'G09', 'G11', 'G12', 'G13', 'G14', 'G15', 'G16'], maxLevel: 5, maxSections: 4 },
            // G17, G18 = rack shelves (Level 1-5, Section 1-4)
            { zones: ['G17', 'G18'], maxLevel: 5, maxSections: 4 },
            // ໂລພື້ນ floor zones (Cat Kitchen)
            { zones: ['G10 ໂລພື້ນ'], maxLevel: 0, maxSections: 0 },
        ],
        'BEAUTY': [
            // E01-E04 = rack shelves (Level 1-5, Section 1-4)
            { zones: ['E01', 'E02', 'E03', 'E04'], maxLevel: 5, maxSections: 4 },
            // E05 = floor zone
            { zones: ['E05'], maxLevel: 0, maxSections: 0 },
        ],
        'STATIONERY': [
            // S01-S08, S10 = rack shelves (Level 1-5, Section 1-4)
            // S09 ถูกเปลี่ยนเป็น Stationery ด้วย แต่ใน MapLayoutSVL.md ไม่ปรากฏ S09 → ข้ามไป
            { zones: ['S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10'], maxLevel: 5, maxSections: 4 },
        ],
        'TOYS': [
            // T09 = rack shelves (Level 1-5, Section 1-4)
            { zones: ['T09'], maxLevel: 5, maxSections: 4 },
        ],
        'CLEANING/BATH': [
            // A01-A03 = rack shelves (Level 1-5, Section 1-4)
            // A01 now goes to L6 (A01-L6-1~4 added 2026-03-26); A02, A03 remain L1-L5
            { zones: ['A01'], maxLevel: 6, maxSections: 4 },
            { zones: ['A02', 'A03'], maxLevel: 5, maxSections: 4 },
        ],
        'INTERIOR': [
            // B01-B03 = rack shelves (B03 starts at L1, B01-B02 start at L1)
            // B03 ใน file ไม่มี L5 (มีแค่ L1-L4)
            { zones: ['B03'], maxLevel: 4, maxSections: 4 },
            { zones: ['B01', 'B02'], maxLevel: 5, maxSections: 4 },
        ],
        'SPORT': [
            // B04 = rack shelves (Level 1-5, Section 1-4) — แยกออกจาก Interior
            { zones: ['B04'], maxLevel: 5, maxSections: 4 },
        ],
        'TOOL/DIGITAL': [
            // F01-F04 = rack shelves (Level 1-5, Section 1-4)
            { zones: ['F01', 'F02', 'F03', 'F04'], maxLevel: 5, maxSections: 4 },
        ],
        'STORAGE': [
            // D01-D07 = rack shelves (Level 1-5, Section 1-4)
            { zones: ['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07'], maxLevel: 5, maxSections: 4 },
            // D08, D09 = floor zones
            { zones: ['D08', 'D09', 'D08-ໂລພື້ນ', 'D09-ໂລພື້ນ'], maxLevel: 0, maxSections: 0 },
        ],
        'FASHION': [
            // C01-C05 = rack shelves (Level 1-5, Section 1-4)
            { zones: ['C01', 'C02', 'C03', 'C04', 'C05'], maxLevel: 5, maxSections: 4 },
            // C06 = floor zone
            { zones: ['C06'], maxLevel: 0, maxSections: 0 },
        ],
    },


    // ══════════════════════════════════════════════
    // ໂພນສີນວນ — Rack Layout (from MapdataPSN.MD)
    // Format: AXX-BX-LX-1 (Zone-Bay-Level-Section)
    //         BX-MX (Display-Module)
    //         M-X (Standalone Display)
    //         CX (Floor Storage)
    // ══════════════════════════════════════════════
    'ໂພນສີນວນ': (() => {
        const psnMap = {};

        const addExact = (cat, items) => {
            if (items.length === 0) return;
            const category = cat.toUpperCase();
            if (!psnMap[category]) psnMap[category] = [];

            // Build abbreviated label for display purposes
            let label = items.join(', ');
            if (items.length > 3) {
                // Determine if it's a range of modules or shelves
                const first = items[0];
                const last = items[items.length - 1];
                label = `${first} → ${last}`;
            }

            psnMap[category].push({ zones: items, maxLevel: 0, format: 'exact', label });
        };

        const addShelf = (cat, zones, skipPrefixes = []) => {
            const result = [];
            zones.forEach(z => {
                for (let b = 1; b <= 3; b++) {
                    for (let l = 1; l <= 4; l++) {
                        for (let s = 1; s <= 4; s++) {
                            const loc = `${z}-B${b}-L${l}-${s}`;
                            const isSkipped = skipPrefixes.some(prefix => loc.startsWith(prefix));
                            if (!isSkipped) result.push(loc);
                        }
                    }
                }
            });
            addExact(cat, result);
        };

        const addModule = (cat, zone, start, end, prefix = '-M') => {
            const result = [];
            for (let i = start; i <= end; i++) {
                result.push(`${zone}${prefix}${i}`);
            }
            addExact(cat, result);
        };

        // --- Execute Rules based on lastLayoutPSN.md ---

        // 1. Kitchen
        addShelf('KITCHEN', ['A01', 'A02', 'A03', 'A04']);
        addModule('KITCHEN', 'B1', 1, 15);
        addModule('KITCHEN', 'B2', 1, 7);

        // 2. Storage
        addShelf('STORAGE', ['A11', 'A12']);
        addModule('STORAGE', 'B2', 8, 14);

        // 3. Cleaning/Bath
        addShelf('CLEANING/BATH', ['A05', 'A06']);
        addModule('CLEANING/BATH', 'B3', 1, 14);

        // 4. Stationery
        addShelf('STATIONERY', ['A07', 'A08']);
        addModule('STATIONERY', 'B4', 1, 7);

        // 5. Beauty
        addModule('BEAUTY', 'B4', 8, 14);

        // 6. Fashion
        addShelf('FASHION', ['A09']);
        addModule('FASHION', 'B5', 1, 7);

        // 7. Tool & Tool/Digital
        addShelf('TOOL', ['A10']); // A10-B1-L1 through A10-B3-L4 (all levels included)
        addModule('TOOL/DIGITAL', 'B5', 8, 14);
        addModule('TOOL/DIGITAL', 'A015', 1, 8);

        // 8. Sports
        addShelf('SPORTS', ['A13']);
        addExact('SPORTS', ['A14-B1-L1-1', 'A14-B1-L1-2', 'A14-B1-L1-3', 'A14-B1-L1-4']);
        addModule('SPORTS', 'B6', 8, 14);

        // 9. Toys
        addModule('TOYS', 'B6', 1, 7);

        // 10. Interior
        addShelf('INTERIOR', ['A14'], ['A14-B1-L1']); // Skips A14-B1-L1-1 to 4 (since it's sports)
        addModule('INTERIOR', 'B7', 1, 7);

        // 11. Floor
        addModule('FLOOR', 'C', 1, 10, '');

        return psnMap;
    })(),

    // ══════════════════════════════════════════════
    // ຕະຫຼາດລາວ — Layout based on TLLNEWMAP.md (updated 2026-03-26)
    // Format: Zone-Level (e.g. A01-1, A01-2, A01-3, A01-4)
    // All zones uniform Level 1-4, no floor-only exceptions
    // ══════════════════════════════════════════════
    'ຕະຫຼາດລາວ': {
        'KITCHEN': [
            // A01-A30: Level 1-4
            { zones: ['A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'A07', 'A08', 'A09', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15', 'A16', 'A17', 'A18', 'A19', 'A20', 'A21', 'A22', 'A23', 'A24', 'A25', 'A26', 'A27', 'A28', 'A29', 'A30'], maxLevel: 4, format: 'tll_new' },
            // Floor
            { zones: ['ໂລພື້ນ K03'], maxLevel: 0, format: 'tll_floor' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'CLEANING': [
            // B01-B10: Level 1-4 (uniform, updated from TLLNEWMAP.md 2026-03-26)
            { zones: ['B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10'], maxLevel: 4, format: 'tll_new' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'STORAGE': [
            // C01-C10: Level 1-4 (uniform, updated from TLLNEWMAP.md 2026-03-26)
            { zones: ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10'], maxLevel: 4, format: 'tll_new' },
            // Floor
            { zones: ['ໂລພື້ນ LO3', 'ໂລພື້ນ N01'], maxLevel: 0, format: 'tll_floor' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'TOOL/DIGITAL': [
            // D01-D10: Level 1-4
            { zones: ['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10'], maxLevel: 4, format: 'tll_new' },
            // Shared floor with FASHION
            { zones: ['ໂລພື້ນ K02'], maxLevel: 0, format: 'tll_floor' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'BEAUTY': [
            // E01-E05: Level 1-4 (uniform, updated from TLLNEWMAP.md 2026-03-26)
            { zones: ['E01', 'E02', 'E03', 'E04', 'E05'], maxLevel: 4, format: 'tll_new' },
            // Floor
            { zones: ['ໂລພື້ນ LO2'], maxLevel: 0, format: 'tll_floor' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'TOYS': [
            // F01-F05: Level 1-4 (uniform, updated from TLLNEWMAP.md 2026-03-26)
            { zones: ['F01', 'F02', 'F03', 'F04', 'F05'], maxLevel: 4, format: 'tll_new' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'FASHION': [
            // G01-G10: Level 1-4 (uniform, updated from TLLNEWMAP.md 2026-03-26)
            { zones: ['G01', 'G02', 'G03', 'G04', 'G05', 'G06', 'G07', 'G08', 'G09', 'G10'], maxLevel: 4, format: 'tll_new' },
            // Shared floor with DIGITAL
            { zones: ['ໂລພື້ນ K02'], maxLevel: 0, format: 'tll_floor' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'STATIONERY': [
            // H01-H10: Level 1-4
            { zones: ['H01', 'H02', 'H03', 'H04', 'H05', 'H06', 'H07', 'H08', 'H09', 'H10'], maxLevel: 4, format: 'tll_new' },
            // Floor
            { zones: ['ໂລພື້ນ K01', 'ໂລພື້ນ LO1'], maxLevel: 0, format: 'tll_floor' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'INTERIOR': [
            // I01-I10: Level 1-4 (uniform, updated from TLLNEWMAP.md 2026-03-26)
            { zones: ['I01', 'I02', 'I03', 'I04', 'I05', 'I06', 'I07', 'I08', 'I09', 'I10'], maxLevel: 4, format: 'tll_new' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'SPORTS': [
            // J01-J02: Level 1-4 (uniform, updated from TLLNEWMAP.md 2026-03-26)
            { zones: ['J01', 'J02'], maxLevel: 4, format: 'tll_new' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ],
        'FOOD': [
            // J03-J05: Level 1-4
            { zones: ['J03', 'J04', 'J05'], maxLevel: 4, format: 'tll_new' },
            // Temp Storage (All-in-One)
            { zones: ['F1-ໂລຝາກ', 'F2-ໂລຝາກ'], maxLevel: 0, format: 'tll_floor' }
        ]
    },

    // ══════════════════════════════════════════════
    // ວັງຊາຍ — Layout based on MapLayoutVX3.19.2026.md
    // Format: Zone-Level-Section (e.g. A01-L1-1, A01-L2-1)
    // Same tll_shelf format as ສີວິໄລ
    // ══════════════════════════════════════════════
    'ວັງຊາຍ': {
        'KITCHEN': [
            // A01-A06: Level L1-L5, Section 1-4
            { zones: ['A01', 'A02', 'A03', 'A04', 'A05', 'A06'], maxLevel: 5, maxSections: 4 }
        ],
        'STATIONARY': [
            // B01-B02: Level L1-L5, Section 1-4
            { zones: ['B01', 'B02'], maxLevel: 5, maxSections: 4 }
        ],
        'STORAGE': [
            // C01-C03: Level L1-L4, Section 1-4
            { zones: ['C01', 'C02', 'C03'], maxLevel: 4, maxSections: 4 },
            // Floor
            { zones: ['ໂລພື້ນ F01'], maxLevel: 0, format: 'tll_floor' }
        ],
        'INTERIOR': [
            // D01-D02: Level L1-L5, Section 1-4
            { zones: ['D01', 'D02'], maxLevel: 5, maxSections: 4 }
        ],
        'TOY': [
            // E01: Level L1-L4, Section 1-4
            { zones: ['E01'], maxLevel: 4, maxSections: 4 }
        ],
        'FASHION': [
            // G01-G02: Level L1-L5, Section 1-4
            { zones: ['G01', 'G02'], maxLevel: 5, maxSections: 4 }
        ],
        'BEAUTY': [
            // H01-H02: Level L1-L5, Section 1-4
            { zones: ['H01', 'H02'], maxLevel: 5, maxSections: 4 }
        ],
        'SPORT': [
            // I01-I02: Level L1-L5, Section 1-4
            { zones: ['I01', 'I02'], maxLevel: 5, maxSections: 4 }
        ],
        'CLEANING': [
            // J01-J03: Level L1-L5, Section 1-4
            { zones: ['J01', 'J02', 'J03'], maxLevel: 5, maxSections: 4 }
        ],
        'TOOL/DIGITAL': [
            { zones: ['K01', 'K02'], maxLevel: 5, maxSections: 4 }
        ]
    },

    // ══════════════════════════════════════════════
    // ເມກ້າມໍ — Layout based on Layout Maygamall.md
    // Format: MSA/MSW/MSD-Section-Level or MSB/MSC-Level
    // ══════════════════════════════════════════════
    'ເມກ້າມໍ': (() => {
        const mgmMap = {};
        const rule = [{ zones: MEGAMALL_ALL_RACKS, maxLevel: 0, format: 'exact' }];

        const categories = [
            'KITCHEN', 'STATIONERY', 'STORAGE', 'INTERIOR', 'TOY', 'TOYS',
            'FASHION', 'BEAUTY', 'SPORT', 'SPORTS', 'CLEANING', 'TOOL/DIGITAL'
        ];

        categories.forEach(cat => {
            mgmMap[cat] = rule;
        });

        return mgmMap;
    })(),

    // ══════════════════════════════════════════════
    // ສົມຫວັງ — Back Warehouse Rack Layout (SV001 → SV045, All Categories)
    // Similar to PSN floor/warehouse racks (PSN001-PSN045) with SV prefix
    // ══════════════════════════════════════════════
    'ສົມຫວັງ': (() => {
        const svMap = {};
        const rule = [{ zones: SV_WAREHOUSE_RACKS, maxLevel: 0, format: 'exact', label: 'SV001 → SV045' }];

        const categories = [
            'KITCHEN', 'STATIONERY', 'STATIONARY', 'STORAGE', 'INTERIOR', 'TOY', 'TOYS',
            'FASHION', 'BEAUTY', 'SPORT', 'SPORTS', 'CLEANING', 'CLEANING/BATH',
            'TOOL', 'TOOL/DIGITAL', 'FOOD', 'FLOOR'
        ];

        categories.forEach(cat => {
            svMap[cat] = rule;
        });

        return svMap;
    })(),

    'ເທຣນນິ້ງ (Training)': (() => {
        const trMap = {};
        const rule = [
            { zones: ['TR-A01', 'TR-A02', 'TR-A03', 'TR-B01', 'TR-B02', 'TR-B03'], maxLevel: 4, format: 'tll_new' },
            { zones: ['ໂລພື້ນ TR01', 'ໂລພື້ນ TR02', 'ໂລຝາກ TR'], maxLevel: 0, format: 'tll_floor' }
        ];

        const categories = [
            'KITCHEN', 'STATIONERY', 'STORAGE', 'INTERIOR', 'TOY', 'TOYS',
            'FASHION', 'BEAUTY', 'SPORT', 'SPORTS', 'CLEANING', 'TOOL/DIGITAL'
        ];

        categories.forEach(cat => {
            trMap[cat] = rule;
        });

        return trMap;
    })()
};

/**
 * Resolve branch_id variants to match BRANCH_RACK_RULES keys
 * e.g. 'ໂພນສີນວນ A' → 'ໂພນສີນວນ', 'ສີວິໄລ' → 'ສີວິໄລ'
 */
const resolveBranchId = (branchId) => {
    if (!branchId) return 'ສີວິໄລ';

    // Direct match first
    if (BRANCH_RACK_RULES[branchId]) return branchId;

    if (branchId.includes('ເທຣນ') || branchId.includes('ເທຮນ') || branchId.toLowerCase().includes('training')) return 'ເທຣນນິ້ງ (Training)';

    const normalized = String(branchId).trim().toUpperCase();
    if (normalized === 'SV' || normalized.includes('SOMVANG') || branchId.includes('ສົມຫວັງ')) return 'ສົມຫວັງ';

    // Try matching by prefix (e.g. 'ໂພນສີນວນ A' → 'ໂພນສີນວນ')
    const keys = Object.keys(BRANCH_RACK_RULES);
    for (const key of keys) {
        if (branchId.startsWith(key)) return key;
    }

    // Fallback
    return 'ສີວິໄລ';
};

// Export resolve function for use in other modules
export { resolveBranchId };

// Legacy export for backward compatibility (defaults to ສີວິໄລ)
export const CATEGORY_RACK_RULES = BRANCH_RACK_RULES['ສີວິໄລ'];

/**
 * Get rack suggestions for a specific category and branch
 * @param {string} category - Product category (e.g., 'KITCHEN')
 * @param {string} branchId - Branch ID (e.g., 'ສີວິໄລ')
 * @returns {string[]} Array of rack location suggestions
 */
export const getRackSuggestions = (category, branchId) => {
    // Resolve branch name (e.g. 'ໂພນສີນວນ A' → 'ໂພນສີນວນ')
    const resolved = resolveBranchId(branchId);
    const branchRules = BRANCH_RACK_RULES[resolved];
    const rules = branchRules?.[String(category).toUpperCase()];
    if (!rules) return [];

    const suggestions = [];
    rules.forEach(rule => {
        rule.zones.forEach(zone => {
            const format = rule.format || 'legacy';

            switch (format) {
                case 'shelf':
                    // PSN Format: A01-B3-L4-1 (Zone-Bay-Level-Section)
                    for (let bay = 1; bay <= (rule.maxBay || 3); bay++) {
                        for (let level = 1; level <= (rule.maxLevel || 4); level++) {
                            suggestions.push(`${zone}-B${bay}-L${level}-1`);
                        }
                    }
                    break;

                case 'display':
                    // PSN Format: B1-M1, B1-M2, ... (Display-Module)
                    for (let m = 1; m <= (rule.maxModule || 14); m++) {
                        suggestions.push(`${zone}-M${m}`);
                    }
                    break;

                case 'standalone':
                    // PSN Format: M-1, M-2, ... (Standalone Display)
                    for (let m = 1; m <= (rule.maxModule || 8); m++) {
                        suggestions.push(`${zone}-${m}`);
                    }
                    break;

                case 'floor':
                    // PSN Format: C1, C2, ... (Floor Storage)
                    for (let m = 1; m <= (rule.maxModule || 10); m++) {
                        suggestions.push(`${zone}${m}`);
                    }
                    break;

                case 'tll_new':
                    // TLL New Format: A01-1, A01-2, ... (Zone-Level only, no section)
                    if (rule.maxLevel === 0) {
                        suggestions.push(zone);
                    } else {
                        for (let level = 1; level <= (rule.maxLevel || 4); level++) {
                            suggestions.push(`${zone}-${level}`);
                        }
                    }
                    break;

                case 'tll_shelf':
                    // TLL Legacy Format: A01-1-1 (Zone-Level-Section) — kept for backward compat
                    for (let level = 1; level <= (rule.maxLevel || 4); level++) {
                        for (let section = 1; section <= (rule.maxSections || 5); section++) {
                            suggestions.push(`${zone}-${level}-${section}`);
                        }
                    }
                    break;

                case 'tll_floor':
                    // TLL Floor format (e.g. "ໂລພື້ນ K03")
                    suggestions.push(zone);
                    break;

                case 'exact':
                    // Exact format: Just use the zone name as is (pre-generated)
                    suggestions.push(zone);
                    break;

                default:
                    // Legacy SWL Format: G01-L1-1 (Zone-Level-Section)
                    if (rule.maxLevel === 0) {
                        suggestions.push(zone);
                    } else {
                        for (let level = 1; level <= rule.maxLevel; level++) {
                            for (let section = 1; section <= rule.maxSections; section++) {
                                suggestions.push(`${zone}-L${level}-${section}`);
                            }
                        }
                    }
                    break;
            }
        });
    });
    return suggestions;
};

/**
 * Get all available categories for a branch
 * @param {string} branchId - Branch ID
 * @returns {string[]} Array of category names
 */
export const getBranchCategories = (branchId) => {
    const resolved = resolveBranchId(branchId);
    const branchRules = BRANCH_RACK_RULES[resolved];
    return Object.keys(branchRules || {});
};

// Export for other modules that need branch-level access
export { BRANCH_RACK_RULES };
