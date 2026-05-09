import { UtilityTools } from '../../src/tools/utility';
import { BookStackClient } from '../../src/api/client';
import { ValidationHandler } from '../../src/validation/validator';
import { Logger } from '../../src/utils/logger';

jest.mock('../../src/api/client');
jest.mock('../../src/validation/validator');
jest.mock('../../src/utils/logger');

describe('UtilityTools', () => {
  let utilityTools: UtilityTools;
  let mockClient: any;
  let mockValidator: any;
  let mockLogger: any;

  beforeEach(() => {
    mockClient = {
      listPages: jest.fn(),
      getPage: jest.fn(),
      getChapter: jest.fn(),
      getBook: jest.fn(),
      listAuditLog: jest.fn(),
      getRateLimitStatus: jest.fn(),
    };

    mockValidator = {
      validateParams: jest.fn((params: any) => params),
      validateId: jest.fn((id: any) => Number(id)),
    };

    mockLogger = {
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    utilityTools = new UtilityTools(
      mockClient as BookStackClient,
      mockValidator as ValidationHandler,
      mockLogger as Logger
    );
  });

  const getTool = (name: string) =>
    utilityTools.getTools().find(t => t.name === name)!;

  describe('getTools', () => {
    it('should return 5 utility tools', () => {
      const tools = utilityTools.getTools();
      expect(tools).toHaveLength(5);
      const names = tools.map(t => t.name);
      expect(names).toContain('bookstack_templates_list');
      expect(names).toContain('bookstack_content_path');
      expect(names).toContain('bookstack_content_summarize');
      expect(names).toContain('bookstack_audit_log_summary');
      expect(names).toContain('bookstack_ratelimit_status');
    });
  });

  // ---------------------------------------------------------------------------
  // bookstack_templates_list
  // ---------------------------------------------------------------------------

  describe('bookstack_templates_list', () => {
    it('should list template pages with defaults', async () => {
      const mockTemplates = {
        total: 2,
        data: [
          { id: 1, name: 'Tmpl A', book_id: 10, chapter_id: null, slug: 'tmpl-a', tags: [], updated_at: '2024-01-01' },
          { id: 2, name: 'Tmpl B', book_id: 10, chapter_id: 5,    slug: 'tmpl-b', tags: [], updated_at: '2024-01-02' },
        ],
      };
      mockClient.listPages.mockResolvedValue(mockTemplates);

      const result = await getTool('bookstack_templates_list').handler({}) as any;

      expect(mockClient.listPages).toHaveBeenCalledWith(
        expect.objectContaining({ count: 50, offset: 0, filter: { template: true } })
      );
      expect(result.total).toBe(2);
      expect(result.templates).toHaveLength(2);
      expect(result.templates[0]).toMatchObject({ id: 1, name: 'Tmpl A' });
    });

    it('should filter by book_id when provided', async () => {
      mockClient.listPages.mockResolvedValue({ total: 0, data: [] });

      await getTool('bookstack_templates_list').handler({ book_id: 7, count: 10, offset: 20 });

      expect(mockClient.listPages).toHaveBeenCalledWith(
        expect.objectContaining({ count: 10, offset: 20, filter: { template: true, book_id: 7 } })
      );
    });
  });

  // ---------------------------------------------------------------------------
  // bookstack_content_path
  // ---------------------------------------------------------------------------

  describe('bookstack_content_path', () => {
    it('should resolve path for a page without a chapter', async () => {
      mockClient.getPage.mockResolvedValue({ id: 1, name: 'Page 1', slug: 'page-1', book_id: 10, chapter_id: null });
      mockClient.getBook.mockResolvedValue({ id: 10, name: 'Book 1', slug: 'book-1' });

      const result = await getTool('bookstack_content_path').handler({
        content_type: 'page',
        content_id: 1,
      }) as any;

      expect(result.path).toHaveLength(2);
      expect(result.path[0]).toMatchObject({ type: 'page', id: 1 });
      expect(result.path[1]).toMatchObject({ type: 'book', id: 10 });
      expect(result.breadcrumb).toBe('Page 1 › Book 1');
    });

    it('should resolve path for a page inside a chapter', async () => {
      mockClient.getPage.mockResolvedValue({ id: 1, name: 'Page 1', slug: 'p1', book_id: 10, chapter_id: 5 });
      mockClient.getChapter.mockResolvedValue({ id: 5, name: 'Chapter 1', slug: 'ch1', book_id: 10 });
      mockClient.getBook.mockResolvedValue({ id: 10, name: 'Book 1', slug: 'bk1' });

      const result = await getTool('bookstack_content_path').handler({
        content_type: 'page',
        content_id: 1,
      }) as any;

      expect(result.path).toHaveLength(3);
      expect(result.path.map((p: any) => p.type)).toEqual(['page', 'chapter', 'book']);
      expect(result.breadcrumb).toBe('Page 1 › Chapter 1 › Book 1');
    });

    it('should resolve path for a chapter', async () => {
      mockClient.getChapter.mockResolvedValue({ id: 5, name: 'Chapter 1', slug: 'ch1', book_id: 10 });
      mockClient.getBook.mockResolvedValue({ id: 10, name: 'Book 1', slug: 'bk1' });

      const result = await getTool('bookstack_content_path').handler({
        content_type: 'chapter',
        content_id: 5,
      }) as any;

      expect(result.path).toHaveLength(2);
      expect(result.path[0]).toMatchObject({ type: 'chapter', id: 5 });
      expect(result.path[1]).toMatchObject({ type: 'book', id: 10 });
    });
  });

  // ---------------------------------------------------------------------------
  // bookstack_content_summarize
  // ---------------------------------------------------------------------------

  describe('bookstack_content_summarize', () => {
    it('should summarise a book with chapters and top-level pages', async () => {
      mockClient.getBook.mockResolvedValue({
        id: 10,
        name: 'Book 1',
        slug: 'bk1',
        description: 'A book',
        tags: [{ name: 'Status', value: 'Active' }],
        contents: [
          { id: 1, type: 'chapter', name: 'Ch 1', slug: 'ch1', description: 'Intro', priority: 1, tags: [] },
          { id: 2, type: 'page',    name: 'Pg 1', slug: 'pg1', description: null,    priority: 2, tags: [] },
        ],
      });

      const result = await getTool('bookstack_content_summarize').handler({
        content_type: 'book',
        content_id: 10,
      }) as any;

      expect(result.type).toBe('book');
      expect(result.stats.total_items).toBe(2);
      expect(result.stats.chapters).toBe(1);
      expect(result.stats.top_level_pages).toBe(1);
      expect(result.contents).toHaveLength(2);
    });

    it('should omit tags when include_tags is false', async () => {
      mockClient.getBook.mockResolvedValue({
        id: 10, name: 'B', slug: 'b', tags: [{ name: 'T', value: 'V' }], contents: [],
      });

      const result = await getTool('bookstack_content_summarize').handler({
        content_type: 'book',
        content_id: 10,
        include_tags: false,
      }) as any;

      expect(result.tags).toBeUndefined();
    });

    it('should summarise a chapter', async () => {
      mockClient.getChapter.mockResolvedValue({
        id: 5,
        name: 'Chapter 1',
        slug: 'ch1',
        book_id: 10,
        description: 'Intro chapter',
        tags: [],
        pages: [
          { id: 1, name: 'Page A', slug: 'pa', draft: false, template: false, priority: 1, tags: [] },
          { id: 2, name: 'Page B', slug: 'pb', draft: true,  template: false, priority: 2, tags: [] },
        ],
      });

      const result = await getTool('bookstack_content_summarize').handler({
        content_type: 'chapter',
        content_id: 5,
      }) as any;

      expect(result.type).toBe('chapter');
      expect(result.stats.page_count).toBe(2);
      expect(result.pages[1].draft).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // bookstack_audit_log_summary
  // ---------------------------------------------------------------------------

  describe('bookstack_audit_log_summary', () => {
    it('should aggregate event counts from audit log entries', async () => {
      mockClient.listAuditLog.mockResolvedValue({
        total: 3,
        data: [
          { type: 'page_create', entity_type: 'page',    created_at: '2024-01-05T10:00:00Z', user: { name: 'Alice' }, user_id: 1 },
          { type: 'page_update', entity_type: 'page',    created_at: '2024-01-06T10:00:00Z', user: { name: 'Alice' }, user_id: 1 },
          { type: 'book_create', entity_type: 'book',    created_at: '2024-01-07T10:00:00Z', user: { name: 'Bob' },   user_id: 2 },
        ],
      });

      const result = await getTool('bookstack_audit_log_summary').handler({}) as any;

      expect(result.by_event_type['page_create']).toBe(1);
      expect(result.by_event_type['page_update']).toBe(1);
      expect(result.by_event_type['book_create']).toBe(1);
      expect(result.by_entity_type['page']).toBe(2);
      expect(result.by_entity_type['book']).toBe(1);
      expect(result.top_users[0]).toMatchObject({ name: 'Alice', count: 2 });
    });

    it('should filter entries by date range', async () => {
      mockClient.listAuditLog.mockResolvedValue({
        total: 3,
        data: [
          { type: 'page_create', entity_type: 'page', created_at: '2024-01-03T10:00:00Z', user: { name: 'Alice' }, user_id: 1 },
          { type: 'page_update', entity_type: 'page', created_at: '2024-01-05T10:00:00Z', user: { name: 'Alice' }, user_id: 1 },
          { type: 'book_create', entity_type: 'book', created_at: '2024-01-07T10:00:00Z', user: { name: 'Bob' },   user_id: 2 },
        ],
      });

      const result = await getTool('bookstack_audit_log_summary').handler({
        date_from: '2024-01-04',
        date_to: '2024-01-06',
      }) as any;

      expect(result.entries_in_period).toBe(1);
      expect(result.by_event_type['page_update']).toBe(1);
      expect(result.by_event_type['page_create']).toBeUndefined();
    });

    it('should use user_id as fallback when user name is absent', async () => {
      mockClient.listAuditLog.mockResolvedValue({
        total: 1,
        data: [
          { type: 'page_create', entity_type: 'page', created_at: '2024-01-05T10:00:00Z', user_id: 99 },
        ],
      });

      const result = await getTool('bookstack_audit_log_summary').handler({}) as any;

      expect(result.top_users[0].name).toBe('user:99');
    });
  });

  // ---------------------------------------------------------------------------
  // bookstack_ratelimit_status
  // ---------------------------------------------------------------------------

  describe('bookstack_ratelimit_status', () => {
    it('should return the rate limiter status from client', async () => {
      const status = { tokens: 8, maxTokens: 10, requestsPerMinute: 60 };
      mockClient.getRateLimitStatus.mockReturnValue(status);

      const result = await getTool('bookstack_ratelimit_status').handler({});

      expect(result).toEqual(status);
      expect(mockClient.getRateLimitStatus).toHaveBeenCalledTimes(1);
    });
  });
});
