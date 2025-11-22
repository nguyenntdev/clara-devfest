import { CONSTANTS } from '../types';

// Helper to generate a random user ID for the session
const getUserId = () => {
  let userId = localStorage.getItem('clara_user_id');
  if (!userId) {
    userId = `user_${Math.random().toString(36).substring(2, 15)}`;
    localStorage.setItem('clara_user_id', userId);
  }
  return userId;
};

export const sendMessageToDify = async (
  apiKey: string,
  query: string,
  conversationId: string | null,
  files: { type: string; transfer_method: string; url?: string; upload_file_id?: string }[] = []
) => {
  const url = `${CONSTANTS.API_ENDPOINT}/chat-messages`;
  
  const body = {
    inputs: {}, // Can be expanded if the specific Dify app requires variables
    query: query,
    response_mode: 'blocking', // Using blocking for simplicity, streaming is better for UX but complex to implement in single-shot
    conversation_id: conversationId || "",
    user: getUserId(),
    files: files.map(f => ({
      type: f.type, // 'image'
      transfer_method: f.transfer_method, // 'remote_url' or 'local_file'
      upload_file_id: f.upload_file_id
    }))
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.message || 'Failed to send message');
    }

    return await response.json();
  } catch (error) {
    console.error('Dify API Error:', error);
    throw error;
  }
};

export const uploadFileToDify = async (apiKey: string, file: File, user: string) => {
  const url = `${CONSTANTS.API_ENDPOINT}/files/upload`;
  const formData = new FormData();
  formData.append('file', file);
  formData.append('user', user);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`
      },
      body: formData
    });

    if (!response.ok) {
      throw new Error('File upload failed');
    }

    return await response.json();
  } catch (error) {
    console.error('Upload Error:', error);
    throw error;
  }
};

export const getSuggestedQuestions = (answer: string): string[] => {
    // Dify sometimes returns suggestions in the response JSON (metadata), 
    // but if it's embedded in text or we want to generate fake ones for the UI:
    // Note: The standard Dify 'blocking' response doesn't always include suggested questions explicitly 
    // unless configured in the Agent. We will parse if available or return empty.
    return []; 
};