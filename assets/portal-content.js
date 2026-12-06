/**
 * The Azusa Network — Member Portal Content Catalog
 * ---------------------------------------------------------------------------
 * Update this single file whenever Scott sends new YouTube/Vimeo video links,
 * Zoom roundtable links, or downloadable PDF/DOCX ministry resources!
 *
 * Supported videoUrl formats:
 *   - YouTube: https://www.youtube.com/watch?v=VIDEO_ID or https://youtu.be/VIDEO_ID
 *   - Vimeo:   https://vimeo.com/VIDEO_ID
 *   - Loom:    https://www.loom.com/share/VIDEO_ID
 *   - Direct MP4 video link: https://.../replay.mp4
 */

window.AZUSA_PORTAL_CONTENT = {
  // Upcoming Live Roundtable Banner
  nextRoundtable: {
    scheduleLabel: 'Upcoming Live Session · Monthly Apostolic Leaders’ Roundtable',
    title: 'Apostolic Leaders’ Roundtable with Dr. Scott & Michelle Reece',
    description:
      'Session Focus: “Sustaining Revival Culture Without Burning Out Your Core Team.” Includes 35 minutes of teaching followed by open pastoral Q&A and prayer.',
    zoomUrl: '', // Paste Scott's live Zoom link here when ready
    discussionGuideUrl: '', // Paste PDF discussion guide link here when ready
  },

  // Roundtable Replays (Watchable inside the Member Portal Video Player)
  replays: [
    {
      id: 'replay-self-governance',
      title: 'Honoring Self-Governance While Walking in Spiritual Accountability',
      speaker: 'Apostle Dr. Scott Reece',
      duration: '54 mins',
      date: 'Roundtable Replay',
      notesLabel: 'Includes Board Charter Guide',
      description:
        'How local churches stay 100% autonomous in property, finances, and governance while walking in genuine apostolic accountability and relational covering.',
      videoUrl: '', // Paste YouTube / Vimeo / MP4 URL from Scott
      downloadUrl: '', // Paste PDF/DOCX notes URL from Scott
    },
    {
      id: 'replay-relational-mentoring',
      title: 'Relational Mentoring: Raising Up Sons and Daughters in the Local Church',
      speaker: 'Dr. Scott & Michelle Reece',
      duration: '48 mins',
      date: 'Roundtable Replay',
      notesLabel: 'Study Notes Included',
      description:
        'Moving beyond institutional hierarchy into authentic spiritual fathering, mothering, and leadership multiplication inside your local church.',
      videoUrl: '', // Paste YouTube / Vimeo / MP4 URL from Scott
      downloadUrl: '',
    },
    {
      id: 'replay-prophetic-integrity',
      title: 'Prophetic Integrity & Healthy Eldership in Spirit-Empowered Churches',
      speaker: 'Azusa Network Apostolic Presbytery',
      duration: '62 mins',
      date: 'Roundtable Replay',
      notesLabel: 'Presbytery Q&A Session',
      description:
        'Practical biblical guardrails for cultivating a thriving prophetic culture with humility, accountability, and pastoral wisdom.',
      videoUrl: '', // Paste YouTube / Vimeo / MP4 URL from Scott
      downloadUrl: '',
    },
  ],

  // Equipping Library (Videos + Downloadable Files for Logged-In Members)
  resources: [
    {
      id: 'res-bylaws-kit',
      category: 'governance',
      badge: 'Bylaws & Governance Kit',
      title: 'Autonomous Local Church Bylaws & Apostolic Advisory Charter',
      description:
        'Editable legal and ecclesiastical templates protecting local self-governance while establishing clear pastoral covering.',
      buttonLabel: 'Download Files',
      fileUrl: '', // Paste PDF / DOCX / Google Drive download link from Scott
      videoUrl: '',
    },
    {
      id: 'res-mentoring-course',
      category: 'mentoring',
      badge: '6-Part Video Course',
      title: 'Relational Mentoring: Equipping Leaders Without Controlling Them',
      description:
        'Taught by Apostle Dr. Scott Reece. Includes team discussion guides for training elders, deacons, and ministry directors.',
      buttonLabel: 'Watch Course',
      fileUrl: '',
      videoUrl: '', // Paste YouTube / Vimeo playlist or course video URL from Scott
    },
    {
      id: 'res-altar-handbook',
      category: 'revival',
      badge: 'Team Training Manual',
      title: 'Altar Ministry & Prophetic Protocol Handbook',
      description:
        'Practical biblical guidelines for training prayer and altar teams to minister with sensitivity, order, and Holy Spirit power.',
      buttonLabel: 'Download PDF',
      fileUrl: '',
      videoUrl: '',
    },
    {
      id: 'res-stewardship',
      category: 'governance',
      badge: 'Financial Stewardship',
      title: 'Pastoral Compensation, Housing Allowance & 501(c)(3) Board Checklist',
      description:
        'Annual compliance templates for church treasurers and independent compensation review committees.',
      buttonLabel: 'Download Kit',
      fileUrl: '',
      videoUrl: '',
    },
  ],

  // Certificate Settings
  certificate: {
    organization: 'The Azusa Network of Churches & Ministries',
    overseerSignatureImageUrl: '', // Optional: paste transparent PNG of Scott & Michelle's signature
    overseerNameLine: 'Apostle Dr. Scott & Michelle Reece',
    overseerTitleLine: 'Apostolic Overseers · The Azusa Network',
    validTerm: '2026–2027 Good Standing Term',
  },
};
