import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronUp, CornerDownRight, MessageCircle, Send } from 'lucide-react';
import { timeAgo } from '../../components/VideoCard';
import { mediaUrl } from '../../lib/api';

function countTreeComments(nodes = []) {
  return nodes.reduce((sum, node) => sum + 1 + countTreeComments(node.replies || []), 0);
}

function insertReplyIntoTree(nodes, parentId, newReply) {
  return nodes.map(node => {
    if (String(node._id) === String(parentId)) {
      return { ...node, replies: [...(node.replies || []), newReply] };
    }
    if (node.replies?.length) {
      return { ...node, replies: insertReplyIntoTree(node.replies, parentId, newReply) };
    }
    return node;
  });
}

function CommentNode({ comment, user, onSubmitReply, depth = 0 }) {
  const navigate = useNavigate();
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [repliesExpanded, setRepliesExpanded] = useState(depth === 0 && (comment.replies?.length || 0) <= 2);

  const replies = comment.replies || [];
  const channelPath = comment.user?._id ? `/channel/${comment.user._id}` : '/';

  const handleReplyClick = () => {
    if (!user) {
      navigate('/login');
      return;
    }
    setReplyOpen(open => !open);
  };

  const submit = async e => {
    e.preventDefault();
    const trimmed = replyBody.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      const ok = await onSubmitReply(trimmed, comment._id);
      if (ok) {
        setReplyBody('');
        setReplyOpen(false);
        setRepliesExpanded(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="comment-node">
      <div className="comment-main-row">
        <Link to={channelPath} className="creator-avatar" style={{ overflow: 'hidden' }}>
          {comment.user?.avatarUrl ? (
            <img
              src={mediaUrl(comment.user.avatarUrl)}
              alt={comment.user.name || 'Creator'}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            comment.user?.name?.charAt(0).toUpperCase() || 'V'
          )}
        </Link>

        <div className="comment-body-col">
          <div className="comment-meta-line">
            <Link to={channelPath} className="comment-author-link">
              {comment.user?.name || 'Creator'}
            </Link>
            <span className="comment-time">{timeAgo(comment.createdAt)}</span>
          </div>

          <p className="comment-text">{comment.body}</p>

          <div className="comment-actions-row">
            <button type="button" className="comment-action-btn" onClick={handleReplyClick}>
              <CornerDownRight size={13} />
              <span>Reply</span>
            </button>

            {replies.length > 0 && (
              <button
                type="button"
                className="comment-action-btn comment-replies-toggle"
                onClick={() => setRepliesExpanded(prev => !prev)}
                aria-expanded={repliesExpanded}
              >
                {repliesExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                <span>
                  {repliesExpanded ? 'Hide' : 'View'} {replies.length}{' '}
                  {replies.length === 1 ? 'reply' : 'replies'}
                </span>
              </button>
            )}
          </div>

          {replyOpen && (
            <form className="reply-composer" onSubmit={submit}>
              <input
                value={replyBody}
                onChange={e => setReplyBody(e.target.value)}
                placeholder={`Reply to ${comment.user?.name || 'creator'}…`}
                maxLength={1000}
                autoFocus
              />
              <div className="reply-composer-actions">
                <button
                  type="button"
                  className="reply-cancel-btn"
                  onClick={() => {
                    setReplyOpen(false);
                    setReplyBody('');
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="reply-submit-btn"
                  disabled={!replyBody.trim() || submitting}
                >
                  {submitting ? 'Posting…' : 'Reply'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {replies.length > 0 && repliesExpanded && (
        <div className="comment-children">
          {replies.map(child => (
            <CommentNode
              key={child._id}
              comment={child}
              user={user}
              onSubmitReply={onSubmitReply}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function NestedComments({
  comments,
  setComments,
  user,
  onPostComment,
  error
}) {
  const navigate = useNavigate();
  const [body, setBody] = useState('');
  const [posting, setPosting] = useState(false);

  const totalCount = countTreeComments(comments);

  const handleRootSubmit = async e => {
    e.preventDefault();
    if (!user) return navigate('/login');
    const trimmed = body.trim();
    if (!trimmed || posting) return;
    setPosting(true);
    try {
      const created = await onPostComment(trimmed, null);
      if (created) {
        setComments(prev => [created, ...prev]);
        setBody('');
      }
    } finally {
      setPosting(false);
    }
  };

  const handleReplySubmit = async (replyText, parentId) => {
    const created = await onPostComment(replyText, parentId);
    if (!created) return false;
    setComments(prev => insertReplyIntoTree(prev, parentId, created));
    return true;
  };

  return (
    <section className="comments-section">
      <h2>
        <MessageCircle size={20} /> Comments <span>{totalCount}</span>
      </h2>

      <form className="comment-form" onSubmit={handleRootSubmit}>
        <div className="creator-avatar">{user?.name?.charAt(0).toUpperCase() || '?'}</div>
        <input
          value={body}
          onChange={e => setBody(e.target.value)}
          placeholder={user ? 'Add something thoughtful…' : 'Sign in to join the conversation'}
          maxLength={1000}
        />
        <button disabled={!body.trim() || posting} aria-label="Post comment">
          <Send size={17} />
        </button>
      </form>

      {error && <p className="form-error">{error}</p>}

      {comments.length ? (
        comments.map(c => (
          <CommentNode
            key={c._id}
            comment={c}
            user={user}
            onSubmitReply={handleReplySubmit}
          />
        ))
      ) : (
        <p className="muted-text comments-empty">No comments yet. Start the conversation.</p>
      )}
    </section>
  );
}
